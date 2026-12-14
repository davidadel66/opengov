# The site

`index.html` and the modules in this folder are the site: a static, dark-only page with no dependencies and no build
step, which reads `data/export/` (see the README at the root for what is in it). Every chart and diagram is SVG drawn
here by hand. Run `npm run serve` at the root and open http://localhost:4173.

## Tabs and addresses

The tabs sit in two rows. The top row holds four sections, **Federal · State · Bills · Charts**, and, at its
right and apart from them, About (`a#about-link`, faint), before the year control. Under it, while the section on show
offers two or more views, a second row (`nav#subtabs`, named by its section) holds them: under Federal, **Overview · Debt ·
Interest · Trust funds · Outlook**. State, Bills and Charts have one view each, so no second row. Each view (tab) has its
own address; a section has none of its own. `web/route.js` holds the sections (`TOP`, with `topOf(tab)`, null for
About), the tabs (`TABS`, in the order of the panels, each with its section as `top`) and the grammar of the address, and
is pure:

```
#/<tab>?<key>=<value>&…        e.g. #/states?fy=2026&map=per_person&st=CA
```

| key | tabs | values (default first) | a change |
|---|---|---|---|
| `fy` | the tabs that show a year (the five of Federal, and States) | a fiscal year of `index.json`; always written | a step in the history |
| `show` | overview, debt, interest, outlook, charts | dollars, share, real, per_person | replaces the step |
| `group` | overview | purpose, agency | replaces |
| `measure` | overview | paid, committed | replaces |
| `range` | overview | 2015, 1940 | replaces |
| `at` | overview | the path of branches open in the diagram, ids joined by `/` | a step |
| `fund` | trust-funds | the file's first fund; oasi, di, hi, smi | replaces |
| `map`, `view` | states | total, per_person; map, ranked | replaces |
| `st` | states | a state's USPS code: its page, in place of the map | a step |
| `s` | charts | none (the catalog's default chart); up to 4 series ids in the order of their colours, an empty slot left empty (`s=,yield_10y`); `s=` is no series; ids past the fourth are left out, and said so | replaces |
| `by` | charts | time, year, president: the chart's view, Over time, Year by year or By president (`byPatch(by)`: a change lets `from` and `to` go); with no `files.terms` in `index.json` an address's `by=president` is let go and said | replaces |
| `from`, `to` | charts | none (all years); in Over time only (in another view an address's are let go, and never written), the period the chart is zoomed to, each a real year, month or day (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`; `zoomKey`), a year reading as its first day for `from` and its last for `to`; a period that ends before it starts lets both go, and the toast says so | replaces |
| `cbo` | charts | 1 where a series chosen has CBO's projection, else 0 | replaces |
| `gov` | charts | none, 1: who held office, an option of Over time (spec §4.4); written in every view, applied in Over time only; with no `files.terms` in `index.json` an address's is let go and said | replaces |
| `log` | charts | none, 1: a log scale, an option of Over time (spec §4.3); written in every view, applied in Over time only | replaces |
| `sum` | charts | none, 12: 12-month totals, an option of Over time (spec §4.2); written in every view, applied in Over time only | replaces |
| `level` | bills | federal, state: the side of the Bills tab | replaces |
| `bill` | bills | none (the list); a bill as the export names it, `<congress>-<kind>-<number>` (`119-hr-1968`): its page, in place of the list; federal only, so with `level=state` an address's is dropped and named; one the data does not have opens the list and is said | a step |
| `notes` | any | `open` opens every note | replaces |

Bills (`#/bills`) is a tab of its own, always offered, with no year control (see "Bills"). A section's own address is an alias of its first view (`ALIASES`: `#/federal` reads
as `#/overview`, `#/state` as `#/states`): nothing is dropped, and the page then writes the view's own address in the same
entry of the history.

A key at its default is left out of the address, except `fy`, so a shared link keeps its year after the default year
moves on. `parseRoute(hash, index, shown)` reads an address: an unknown tab, a tab the site does not show, an unknown key
or value falls back to its default and is named in `dropped`; series ids past the fourth are in `over`, and `said` gives
the sentences for what else the page changes in an address ("Up to 4 at once: {ids} was left out.", "The period asked
for ends before it starts, so the chart shows all years.", `BACKWARDS`), which the toast gives rather than that they are
not in the data. `periodBounds(key)`, a period's first and last day, is here, so the address can check a zoom's period;
web/charts-views.js, which places every point by it, hands it on.
Two keys of older Charts addresses are `RETIRED`: read, never applied, never in `dropped` and never written. `t=index` and
`t=yoy` say "Index = 100 and the change from a year earlier are no longer offered: the chart shows each series as
published.", `tbl=1` says "The table is no longer shown: the download button over the chart gives every value.", and
`t=published` says nothing. `formatRoute(view, index)` writes one. `navKind` says
whether a change is a step (`push`) or not (`replace`), by the table above; another grouping or measure replaces even
where it cuts the diagram's path back. `LEGACY` maps the anchors of the old page of one column
(`#debt`, `#history`, …) to their tabs; `#history` opens the gap since 1940 without changing how amounts are shown.

In `index.html`, `go(patch, { push })` is the only way what the page shows changes: it merges the patch into `state`,
writes the address (`history.pushState` where `navKind` says the change is a step, else `replaceState`, keeping the place
scrolled to in the entry left; `push: true` where the change cannot say so itself), and draws
what changed. Back and Forward (`popstate`), and an address typed or followed (`hashchange`), read the address again and
restore the place scrolled to. Checks that need the data are the page's: a diagram path the year does not have is cut
back to its deepest level, a state code the year does not have is dropped, and the address is replaced; a part of an
address that was not used is said once, in `#toast`. A tab chosen in the bar scrolls to the top, focuses the tab's
heading and names the window ("Debt, 2026 · OpenGov", "Bills · OpenGov"); loading the page and Back do not move the focus.

`drawTabs()` draws both rows. A section (`[data-top]`) is shown while it offers a view; its link is the address of the
view a press opens, with everything else as it is now: the last view shown in that section during the visit
(`site.last`, set by `showTab()`, not kept in the browser), else its first view offered. The section on show is marked
`aria-current="true"` over its second row and `"page"` where it has none. A view (`[data-tab]`: the second row, and About)
is shown while offered, a view of a section only while that section is on show; its link is its own address, and the
one on show is marked `"page"`. A row that scrolls sideways brings the link on show to its middle, and never scrolls the
page (`centerIn`). A middle click, or one with a modifier key, on either is left to the browser. The year control is on
the five views of Federal and on States.

From 760 pixels the bar is one row 56 high, sticky, and the second row is 40 high, sticky under it (`top: 56px`), its
links lined up with the content; a section's heading scrolled to clears both (`scroll-margin-top: 104px`). Up to 979
pixels the name drops its tagline, so the four sections fit. On a phone the bar is two
rows: the name and About (40 high) scroll away, and the sections and the year control (44 high) stay; the second row is
not sticky, and scrolls sideways with the same snap and right-hand fade as the sections.

## What draws when

`render()` is the one entry that draws, and only its newest call may (web/lib.js `newest`). It draws Overview, Debt,
Interest, Trust funds and Outlook every time, whichever tab is shown. The map and a state's page are drawn only while the
States tab is shown: the outlines and the module that reads them come from a CDN (web/map.js, loaded the first time the
map is wanted), and the map measures itself, which it cannot do while hidden. Showing the States tab draws it when the
year or what it shows has changed since it was last drawn, and otherwise measures the map again. The ranked view is drawn
with the map, which is still made in its place (hidden): the map says which places have an outline. Going back to the map
shows it before colouring it, because colouring it measures it. About is drawn from
`index.json` and `perspective.json` (web/about-views.js). Charts too is drawn only while it is shown (see "Charts"):
`chartsKey` is what it was drawn for, and showing the tab draws it again only when that has changed. Bills is the same
(`billsKey`; see "Bills").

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
in one of three views (`by`): **Over time**, on one calendar time axis, with its options 12-month totals (`sum=12`), a log
scale (`log=1`) and who held office (`gov=1`); **Year by year**, a line a year across the months of a year; and **By
president**, a line a term across the months since it began. Each is a bullet below. web/charts-views.js says what is
drawn and where, and is pure, with web/charts-by.js (Year by year, 12-month totals) and web/charts-terms.js (who held
office, By president); web/charts-page.js draws it
(`drawCharts(ctx, stale)` from `render()`, `wireCharts(ctx)` once for the controls in the markup). `ctx` is what the
page shares: `store` (what the tab keeps between drawings, `chartsStore()`), `state`, `go`, `render`, `openSheet`,
`closeSheet`, `tipShow` and `hideTip`, `toast`, `use` (the sources line), `dropped` (a part of the address the data
does not hold), `tagPair`, `data()` (index, perspective, projections, history), `persp()` and `keep` (what the browser
keeps, every read and write inside try/catch) and `said` (a sentence on what the page changed in the address: with the
toast of an address followed, else at once). `chartsKey(state, store)` is what the tab was drawn for: the series, the view,
how amounts are shown, the period zoomed to, CBO's projection, who held office, the log scale, 12-month totals, `notes`,
whether the list is open, and the window's width and height.

The tab, top to bottom: its heading (`h2#h-charts`, for a screen reader only, and still what the tab focuses); beside
the list, `#ch-top` (on a phone "+ Data (n)" first, then the chips of the series chosen, each its colour, short title,
publisher and ×, on a phone its title and × only as W12 draws it, the publisher kept for a screen reader and named in the
legend and over the panel; and last, at the chart's top
right at every width, the download, `button#ch-csv.icon`: an arrow into a tray, named "Download CSV of this chart", 32
pixels to the touch or 44 on a touch screen, disabled while nothing is drawn); `#ch-toolbar` with `#ch-opts`, the
options that apply, each shown only while it does (`select#ch-show`, "Show amounts as", while a series chosen converts,
a way that converts none of them disabled; `#ch-cbo-box`, CBO's projection, while one has it; `label[data-opt=sum]`
(`#ch-sum-box` > `input#ch-sum`), "12-month totals", while one has `views.sum12`; `label[data-opt=log]` (`#ch-log-box` >
`input#ch-log`), "Log scale" ("Log" on a phone), while a panel could be drawn on one; `label[data-opt=gov]`
(`#ch-gov-box` > `input#ch-gov`), "Who held office", while `index.json` names `files.terms`; each in Over time only, a
press `go({ sum })`, `go({ log })` or `go({ gov })` in place of the step; at 390 pixels "Show amounts as", CBO, Log and
Who held office fit one row, as W12 draws them, by narrower gaps under 760 pixels; and at the row's end, while
the chart is zoomed, `button#ch-all`, "{a} – {b} · Show all" ("{a}–{b} ×" on a phone), named "Show all years. The chart
shows {a} to {b}.", which shows all years again: `allWords`), hidden while none does; the chart; `button#ch-table-link` "Data table for this chart", visually hidden until it has the focus, which it moves to
`div#ch-table.sr-only` (a `<table>` of what is drawn, a row a period of the period on show, newest first, at most 500,
captioned with the series' short titles, "by period, newest first. The CSV has every row.", then "{n} older rows are in
the CSV."; nothing in it takes the focus); the values pinned; the legend; the tags; and, with nothing chosen,
`#ch-empty`. No ⓘ sits above the chart: what a number needs said is a tag under it.

- **Periods.** `periodBounds(key)` gives a period's first and last day: `FY<y>` (October to September from 1977, July
  to June from 1844 to 1976, January to June in 1843, the calendar year before; July to September 1976 is in none),
  `YYYY`, `YYYY-Qn`, `YYYY-MM`, `YYYY-MM-DD`. Time across the chart is in days. `placeOf(def, key)` puts a point by its
  kind: a flow is a step across its period; a value of a day on that day; a stock keyed by a period (a month-end level
  BLS keys by its month, `job_openings`) on the period's last day; an average, rate, index or count at its middle.
- **Choosing.** `slotsOf` and `toggle`: a series takes the first empty slot and its colour (`SLOTS`: blue, amber,
  teal, violet) and keeps it while it stays chosen; removing one leaves its slot empty in the address; a fifth is
  refused (`FIFTH`). `selectionOf(state, catalog)` reads the state against the catalog: unknown ids dropped and named,
  the transform drawn (as published: the page offers no other), whether CBO's projection is (by default where a series
  chosen has one), the years. With no `s` in the address the page opens `defaultChart(catalog)` before it draws
  anything: the catalog's `default` (else, from an older export, its first preset whose series are all listed), its
  series and CBO's projection only, so the way of showing amounts (the whole site's) and the years (all of them, unless
  the address names some) stay as they are. "Open in Charts →" names no years either. `selectionOf` reads `from` and
  `to` as the address writes them (a year, month or day each), none where the period ends before it starts. With `s=` the tab says "Pick up
  to 4 series from the list." beside the list (and, while the list is collapsed, a button "Show the list" that opens
  it), or "Pick up to 4 series: press + Data." below 1100 pixels.
- **What is drawn.** `chartsModel({ catalog, state, files, index, P, Pr, H })`: each series' points as published, or
  converted with web/perspective.js `convert()`. (The model can still draw a state's `t` as `index` (each divided by its
  first point in the first year every series has one, times 100) or `yoy` (against the same month, quarter or fiscal
  year a year before, 52 weeks for a weekly series), and its tests keep both; the page no longer offers them.) Converted
  with
  web/perspective.js `convert()` (only series whose catalog `converts` names the mode; a stock with its own month's
  price index). A transform is offered only when every series chosen allows it (`offerOf`, with the reasons); a series
  the mode does not convert is drawn as published. Panels: one an axis key after the change (`percent:of_gdp`,
  `usd_real:<kind>`, `usd_per_person:<kind>`, `index:common`, `percent:change_yoy`), never two units on one axis.
  Seasonal adjustment is part of an axis key where one unit is published both ways (`usd:flow:month:sa`,
  `usd:stock:sa`, `index:1982-1984=100:sa`, `persons:sa`), so series that share an axis share their adjustment, and
  an adjusted series' unit label names it.
  CBO's projection (web/outlook-views.js `seriesTail`) follows a series that has one after the newest finished year, in
  dollars or as CBO's own shares of GDP, dashed on a band. A fiscal year not over is never a point.
- **12-month totals** (`sum=12`, spec §4.2). A series the catalog gives them (`views.sum12`: the three Monthly Treasury
  Statement series), drawn as published, has each month as the sum of the 12 months to it, added in whole cents
  (web/charts-by.js `twelveMonth`), from its 12th month on, where the chart then starts; the month's own value stays its
  `raw`. Its axis is its own, `usd:flow:12m` (`SUM12_UNIT`, "Dollars over the 12 months to each month"), so it never
  shares a panel with a month's amounts or a fiscal year's. A month never published leaves the 12 totals that would add
  it undrawn, a break named in a tag; the first 11 months are none. Its tooltip row says "12 months to {Mon YYYY}"; its
  pop-up (`twelveSheet`) the 12 months, each with its published text, statement and request, a month a later statement
  restates with that later figure and its row, and in September "= the fiscal year's 12 months of Table 1", never a
  claim to equal any other table. Tags: `12-month totals · calculated by OpenGov` (naming the first total), Year by year's
  `Past years: September statements · FY{y}: newest statement` while a total in view adds a month of the fiscal year in
  progress, and `Not adjusted for calendar shifts`. Zoomed, its file is loaded from 11 months before the period
  (`loadFrom`), so the first totals in view have their months.
- **A log scale** (`log=1`, spec §4.3). A panel is drawn on one where every series in it has `views.log`, it is not a
  share of GDP, and every value it draws in range is above zero (`logOK`; else `why`: a share, a rate, values at or below
  zero); `model.log` says whether the scale is asked for, could be drawn (`offered`) and is. Such a panel is a
  web/chart-draw.js `logFrame` (each power of ten the same height), its range out to the 1, 2 or 5 times a power of ten
  around what it draws (`logRange`), its amounts up the side those marks, no two closer than 18 pixels, the 1s kept first
  (`logTicks`), worked out afresh for a zoom; no zero line; its unit ends " · log scale". The other panels stay linear,
  and the tag `Log scale: equal steps are equal % changes` (rule `scale`) names each and why. The charts drawn on
  `frame` are unchanged.
- **Who held office** (`gov=1`, spec §4.4; web/charts-terms.js, pure). `data/export/charts/terms.json` (`loadTerms`, asked
  for the first time the ribbons are, never before) gives three rows over the first panel, 12 pixels high (10 on a
  phone) and 2 apart, their names in the left margin ("President", "Senate", "House"; "Pres.", "Sen.", "House" on a
  phone), which the margin is made wide enough for (`ribbonBlock`, added to the first panel's `topsOf`). A segment a term,
  a Senate majority period and a Congress (`govOf`), clipped to the chart's days, from the file's first day (4 March 1933)
  to the catalog's `data_changed_at` at most and never over CBO's band, so a projected year is under no president; 1
  pixel between two. Party is never a colour alone: D solid (`var(--line)`), R hatched (`#ch-hatch`, a pattern in
  `var(--faint)` in the page's markup), any other party or none unfilled with a dashed edge, and the letter on every
  segment 10 pixels wide or more, "Obama · D" on the President's row where it fits (`segWords`). No line runs through the
  panels. Over a ribbon the tooltip names who held each office at that moment (`officeTip`: "President: Barack Obama (D)
  · Jan 20, 2009 – Jan 20, 2013", "Senate: Democratic majority · …", "House: … · 111th Congress"), and a click opens the
  segment's pop-up (`officeSheet`) and pins nothing: a term's House Historian rows and its party row (NARA's election
  page, or the Senate's page of the Vice Presidents for a president by succession), as printed, each with its page, its
  saved file and its request, and OpenGov's split of a presidency into terms; a Senate period's interval rows and
  footnotes; a House's row and "Majority worked out by OpenGov from the seats as first elected (House Historian)". The
  values pinned add a row each for the President, the Senate and the House, each holder a button to the same pop-up,
  and the slider's words add "President Obama (D), Senate D, House R": both read over the days the values are of
  (`momentOf`: a balance's day, a month's or a fiscal year's whole period, so a fiscal year that ran under two
  Congresses names both, "House D then R"). Tags: `Who held office, not who caused the change` (rule `office`; with three
  terms or fewer drawn, how many; where CBO's band cuts the rows, that no projected year is put under a president);
  while a fiscal-year series is drawn, `First fiscal year of each term began under the predecessor` (rule `timing`), its
  note a sentence a term worked out with `periodBounds` ("FY1975 began on 1 July 1974, under Nixon; Ford took office on 9
  August 1974."); `Presidents and Congress before 1933 not drawn` (rule `absent`) where the chart starts earlier; and
  `Who held office not drawn` where the file could not be loaded. The sources line then names the House Historian, the
  Senate and, for a term elected, NARA. Year by year draws none.
- **Zoom** (spec §3.8). The chart is drawn for the period zoomed to: `chartsModel` clips its days (`domain`) to the first
  day of `from` and the last of `to`, out of all the days the series reach with CBO's years (`span`, the catalog's first
  and last periods with the file's, since zoomed a series in decade parts has only the parts of the period loaded). A
  point is in range where it sits within those days; a flow drawn as a step, where its period overlaps them (the year
  before a zoom that starts with a year is not on show). The axes are fitted to the points in range, zero kept where the
  unit keeps it; the table and the CSV are the periods on show. CBO's band, its words, its tag, the legend's dashed key
  and CBO's pill in the sources line are there while a projected year is in range (zoomed into the band, its words sit at
  the plot's left with no hairline; CBO's projection is projections.json's, so it is drawn although no part of the
  series' own file is needed, a flow's still as steps cut at the plot's edges). The fiscal year in progress keeps its
  tag. `model.zoom` is the period's two ends and its first and last days in words, to the precision asked for (`a`,
  `b`); `model.zoomOutside` says the period lies wholly
  outside the span: the page then shows all years, takes the period out of the address and says "The period asked for is
  outside this chart's data, so it shows all years." (`OUTSIDE`, checked against the catalog before any file is loaded).
  `zoomRange(model, a, b)` is the period a drag from day `a` to day `b` zooms to: snapped outward to the first and last
  day (`place.b0`, `place.b1`) of the periods of the lead series it touches (the first series chosen with a point in
  range, CBO's projected years included, so a fiscal year before 1977 snaps to July–June; a value dated a day that ends
  a longer period, as debt at a fiscal year's end or a quarter's level, stands for that period, `heldBy`, so a drag
  across part of a fiscal year takes all of it: "Oct 2007 – Sep 2012"), written as days for a daily or weekly series and
  as months otherwise; null where it holds fewer than two of the lead's points; all years (no keys)
  where it covers the whole span. `zoomStep(model, at, factor)` is a key's: `+` halves the period on show around the
  keyboard's point, inside it; `−` doubles it, inside the span, up to all of it; each snapped as a drag is. `CBO projection · not money spent`; `CBO's GDP · BEA's GDP` as a share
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
  (`dateTicks`: years; the first of every 1, 2, 3 or 6 months where fewer than two years fit; a day every 1, 2, 7 or 14
  days, "Mar 5", the weekly ones on Mondays, where fewer than two months do), flows as steps (`stepPath`), more points than pixels through `envelope` (each column's lowest and
  highest, and the first and last). The label of each line is at its right end in the margin, spread so none touch
  (`spreadAll`: labels that would touch are put in one run, 14 pixels apart, centred where they want to be, so any number
  close together come apart);
  on a phone, where that margin would take the plot, the panel's series are named in their colours on a row over it.
- **Pointing.** `tipAt(model, day)`: each series' own point (the one whose period holds the moment; for a series of
  days the nearest within half its spacing), with its own period, and the lead flow's period shaded. CBO's projected
  point says so after its period (`FY2030, CBO projection`) and carries CBO's pill, in the tooltip, the values pinned
  and the slider's words. A click or Enter
  pins the values under the chart (`#ch-readout`; values pinned at a moment a zoom leaves out are let go), each an amount that opens its pop-up (`pointPart`, `pointSheet`):
  Treasury's figures and OMB's cells give the pop-up the rest of the site gives them; any other point its source,
  measure, period, the request that returns it, and its FRED id as a link only; a calculated point says how and from
  what; a restated month gives the later figure. The keys on the chart: ← and → from point to point of the first
  series, Page Up and Page Down a year, Home and End; `+` (or `=`) and `−` zoom, `0` shows all years (with Ctrl, Cmd or
  Alt they are left to the browser, whose page zoom they are). A double-click shows all years and lets the pinned values go.
- **Year by year** (`by=year`, spec §4.0 and §4.1 of the navigation spec; web/charts-by.js `yearsModel`, pure). `#ch-views`
  (`div.seg`, "View", first in `#ch-toolbar`, shown while the catalog has `views`) holds "Over time", "Year by year" and,
  while `files.terms` is named, "By president" ("Time", "Years", "Presidents" on a phone, the long words their names); a press is `go(byPatch(by))`, in place of the step. Each chosen
  series the catalog's `views.years` suits is a panel of its own, its lines years, across the months of a year (`model.x`:
  October to September for the three Monthly Treasury Statement series, January to December for the rest; a value at the
  end of its month, or of its day; under 760 pixels every other month named). On a fiscal axis a line is a fiscal year's
  running total from zero on 1 October, its months added in whole cents, from the series' first October to the year in
  progress, which ends at its last published month ("FY2027 so far"); a month never published (a null, or a month
  missing from the file) stops the line, and a year whose October was never published is a line with no total, named
  in the tag ("A fiscal year missing its October has no running total."); only a year whose October is before the
  series begins is left out. On a
  calendar axis a line is the change since the end of the year before (December's value, or the last published day of the
  year before for a weekly or daily series), in percent, or in percentage points for a rate; a year with no base is not
  drawn, a month never published breaks the line; the last ten years are named, and "All {n} years" draws the rest faint.
  The axis is the first suited series'; a series on the other, or one the view does not suit, is not drawn, and its tag
  `{short}: not drawn by year` says why (`views.why.years`). With none suited, `#ch-empty` says "Year by year needs a
  monthly, weekly or daily series." and offers "Add {short}" (`mts.balance`, `cpi_u`), disabled with four chosen. Each
  line has a style: the year in progress in its series' colour (2.5 px), the one before at 55%, a marked one in
  `var(--fg)`, the rest faint and named in the tooltip where the pointer is near (`nearLine`). `#ch-lines` (a group,
  "Years", under the plot) has a button a line, newest first, those drawn in a style of their own pressed (at first the
  year in progress and the one before); up to four (`MARKS`, a fifth refused with `MARKS_FULL`), kept in the store
  (`marks`, `allYears`) with the zoom, and let go with it when the view or the series change. Its tooltip is "Through
  {Month}" (or the month, or the day) with every line named, newest first; a pinned total's pop-up gives the sum and each
  month added with its text, statement and request ("= the fiscal year's 12 months of Table 1" in September), a month a
  later statement restates with that later figure and its row (`restatedWords`, as Over time's pop-up of the month, the
  total adding the year's own figure) and a chip, "A month restated later" or "{n} months restated later"; a change
  its two values each with its request. The moment pinned and the keyboard's place are months across here, days over
  time: a change of view lets both go (`atFor`). Tags: `Running totals from October · calculated by OpenGov`, `Past years:
  September statements · FY{y}: newest statement` (while a year in progress is drawn), `Not adjusted for calendar
  shifts` (rule `timing`); `Change since the end of the year before · calculated by OpenGov` (its note §4.1's words in
  two sentences, each 25 words or fewer); the breaks; and
  `{short}: not converted` for a dollar series while amounts are shown another way, as "Show amounts as" and CBO's
  projection apply in Over time only. The table is a row a month and a column a year; the CSV has `transform` year,
  `kind` calculated and the line in its last column, `line`; the file is `opengov-year-{ids}-{from}-{to}.csv`.
- **By president** (`by=president`, spec §4.5; web/charts-terms.js `presidentModel`, pure). Offered ("By president",
  "Presidents" on a phone, third in `#ch-views`) while `index.json` names `files.terms` and the catalog has a series with
  `views.president` (`presidentOffered`); terms.json is loaded the first time the view is drawn. Each chosen series the
  view suits is a panel of its own, its lines the terms of terms.json whose base its file published: the last full month
  before the term began, or the last full quarter for a quarterly series (`baseOf`: Dec 2024 and 2024 Q4 for 20 January
  2025, Mar 1945 and 1945 Q1 for 12 April 1945). Point n is the base plus n months (n quarters, at 3n months across), kept
  while its period ends by the term's end, so a term that ended early stops at its last full month; the term in office runs
  to the series' newest period, never further. Each is the change since the base, worked out by OpenGov: in percent
  (`(v / base − 1) × 100`) for an amount, an index or a count of jobs, in percentage points (`v − base`, to the
  publisher's decimals) for a rate, as `views.president.measure` says; every line is 0 at x = 0. A term whose base was
  never published is not drawn and said; a month never published breaks its line. The axis is months since the month
  before each term, 0 to the longest term drawn, marked "0 · 1 yr · 2 yrs · 3 yrs · 4 yrs" (every 6, 3 or 1 months
  zoomed), with "months since taking office" on a row under the marks (`model.x`: `term_month`). Lines are newest first:
  the newest term in its series' colour, labelled "{short} {year} · {P}, so far, {n} months" while in office (n from the
  data; quarters for a quarterly series), the one before at 55%, a marked one in `var(--fg)`, the rest faint and named in
  the tooltip where the pointer is near. `#ch-lines` ("Terms") holds "Democratic terms" and "Republican terms"
  (`data-line="party:D"`, `party:R`), each marking every term of its party with its label, then a chip a term, "{short}
  {year} · {P}", newest first, up to four pressed; a party's press lets the single marks go and a single press lets the
  party go; pressed again, a party gives back the newest term and the one before (`marks`: a list, `party:D` or
  `party:R`). Under 760 pixels the chips sit in `details.ch-terms` "Terms ({n})", the party buttons outside it, on one row.
  Never an average, a rank or a party's total. The tooltip is "Month {n} in office" with the lines labelled; a point's
  pop-up opens "{title}, {name} term ({start} – {end or in office}), {period} ({n} months in): {change}. Calculated by
  OpenGov: {period} {value} ÷ {base period} {value} − 1." ("−" for a rate), then both published values with their sources
  and requests, the term's House Historian row and party row (NARA's, or the Senate's page of the Vice Presidents) as
  printed with their requests, OpenGov's split of the presidency where there is one, and the Congress at the term's start
  ("House R · Senate D"). Tags: `Change since the month before each term · calculated by OpenGov` ("quarter", or "month or
  quarter", as the series drawn are), its note spec §4.5's in sentences of 25 words or fewer; `A term, not a president's
  doing` (rule `office`); the breaks and the terms not drawn; `{short}: not drawn by president` for a series the view does
  not suit (`views.why.president`); `{short}: not converted` for a dollar series while amounts are shown another way; `By
  president not drawn` where terms.json could not be loaded. With none suited, `#ch-empty` says "By president needs a
  monthly or quarterly series of jobs, prices, output or rates." and offers "Add {short}" (`payrolls`, `unemployment`).
  The table is a row a month in office and a column a term, newest first; the CSV has `transform` president, `kind`
  calculated and the term's id in `line` (`obama-2009`); the file is `opengov-president-{ids}-{from}-{to}.csv`, the years
  the first and last terms drawn began. The sources line adds the House Historian, the Senate and, for an elected term,
  NARA.
- **Dragging** (web/charts-page.js). A press with the primary button (a finger, a pen) inside a panel's frame is
  followed, the pointer captured; once it has moved `DRAG` (6) pixels sideways it is a drag: the tooltip and hairline
  give way to a `rect.zoombox` over every panel's frame from the press to the pointer, and the tooltip says "Zoom to {a}
  – {b}" (`zoomRange`'s) or "Drag across a longer period to zoom" (`TOO_SHORT`). Let go, it zooms (`setZoom`: `from`
  and `to` in place of the step the address is in), and the click that follows pins nothing (`swallow`, cleared at the
  next press). A press that moves less is a click and pins. Escape or `pointercancel` lets a drag go. The chart has
  `touch-action: pan-y pinch-zoom`, so on a touch screen the page still scrolls up and down and pinch-zooms; a finger that
  moves up or down first is the page scrolling, never a drag, and a sideways one zooms. A view other than Over time
  (Year by year, By president) keeps its zoom in the store instead (`zoom`, in its own units across, `zoomRange`'s `x0` and
  `x1`), let go when the view or the series change (`zoomFor`).
- **Table and CSV.** `tableOf(model)` (newest first, at most 500 rows: the table for a screen reader), `csvOf(model)` and
  `csvName(model)` (spec §8.6): the download saves the CSV of what is drawn, every row of the period on show; its last
  column, `line`, is empty over time. A 12-month total's row is `calculated`, `transform` sum12, its month's own value in
  `value_published` and the total in `value_shown`, and `calculation` names its 12 months. In the table a column of
  12-month totals is headed "{short} (12-month totals)", and so is named in its caption, so a screen reader never hears a
  total as the month's own value.
- **Loading.** The catalog when the tab is first shown (`loadCatalog`); each series' file, only the decade parts the
  period zoomed to needs (`partsFor`, given its bounds' years; `loadSeriesPart`, joined with `joinParts`), when chosen. The chart is drawn at once, a chip
  reading "Loading…" until its file arrives; a file that cannot be loaded says so on its chip with Retry
  (`forgetSeriesPart`), and the others draw.

- **The list of every series** (`#ch-panel`): from 1100 pixels a sticky side panel beside the chart (`PANEL_FROM`,
  `SIDE`) that scrolls up and down only (`overflow-x: hidden`: a part of a pixel too wide drew a horizontal scrollbar
  under it), whose head (`.ch-side-head`) holds its toggle (`#ch-panel-toggle`, ‹ "Hide the list of data") and "Data · n of
  4", and whose body (`#ch-panel-body`) the search and the list. Collapsed, the list is a rail of 40 pixels where it was
  (`.ch-grid.collapsed`, `RAIL`: the rail and its gap of 16), holding the toggle (› "Show the list of data (n chosen)")
  and n; the chart is drawn again, `SIDE − RAIL` wider, the focus stays on the toggle and the address does not change.
  The browser keeps the choice (`og.chPanel`, 'open' or 'closed', through `ctx.keep`); with none kept, or none that can
  be read, the list opens. Below 1100 pixels there is no toggle: a sheet over the page that `#ch-add` ("+ Data (n)")
  opens: `role=dialog`, `aria-modal`, named by its
  head "Data · n of 4", 85% of the window high, with a grab handle and Done. The focus goes to the search; Tab goes round
  Done, the search and the list (`focusables`); Done, Escape and a press on `#ch-scrim` close it and give the focus back
  to "+ Data". Choosing a series leaves it open. In it: `#ch-search` (`matches`: every word typed, in any case, in the
  title, short name, publisher, code or FRED id; the address does not keep it), and `#ch-list` (`listOf`): the catalog's
  categories in order as `<details>` with their counts (`Prices · 8`) and an ⓘ (pressing it opens the category too), those in no group
  first and each group nested; a series of a category the catalog does not name comes last, under its key. A row is
  `button.ch-row[data-series][aria-pressed]`: its swatch (filled in its slot's colour while chosen) and its short title,
  nothing else (its full title is its `title`). Its ⓘ opens under the row (`seriesNote(def, catalog)`, spec §8.8):
  first `rowLine`'s words, "Newest: {value} · {period} · {publisher}" (the value in its unit, the publisher's decimals),
  with " · stops at {Mon YYYY}" where it ends further behind the day the data last changed than its frequency allows
  (`lateOf`, `LATE_AFTER`: 14 days for a daily series, 21 weekly, 100 monthly, 200 quarterly, 550 yearly, 400 a fiscal
  year); then what it is; publisher, program and code · how often · its adjustment · calendar or fiscal; how it is
  revised, on a line of its own; "Also on FRED as {id} ↗" (a link only) and whose numbers OpenGov takes; its facts; "Not
  the same as {title}." and the catalog's words about it, a sentence each; "Why: …". The site's own words never make a
  sentence past 25 words; the catalog's sentences are shown as written (a test holds the one to the other), and
  test/charts.test.mjs holds the catalog's own words to 25 a sentence too. A press on
  a row is `toggle` (the same step of the history); a fifth is refused with `FIFTH` in
  `#toast`. The list is made again only when the catalog or the search changes (so a row keeps the focus); each drawing
  marks the rows chosen and opens the category of a series chosen since (by an address, a chip or the default chart).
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
  words what is there), named with its keys (", plus and minus zoom, 0 shows all") and `aria-keyshortcuts="+ - 0"`. The hairline and the shading are drawn in each panel's own frame, never across the rows of words
  between panels or the labels at the ends; pointing or clicking outside the plot shows and pins nothing.
- **Sources**: a Board point's source is its release (`table`: H15, H41, H6, G17, G19, Z1, H10, DSR), the Board's Unique
  Identifier (`code`), the day the Board prepared the file, and a GET of the release's whole zip; a daily series' point
  (`dollar_index`) names the saved file of its calendar year (`data/raw/fed_ddp/H10/<year>.json`), dated the day the
  file its rows were taken from was prepared, so a new day changes only the newest decade part; a quarterly one
  (`debt_service`) is keyed `YYYY-Qn` (`period_format` 'quarter'); a Daily Treasury
  Statement point's, the account's name that year and the column its balance is in; a Census point's, the release's zip
  (Table H-5's, the workbook and its row); FHFA's, its whole master file. `dollar_index` has no point on days the Board
  marks ND; `fed_remittances` and `trade_balance` cross zero (the catalog's `crosses_zero` list names every series that does).

## Bills

The Bills tab (spec §6.3; web/bills-views.js, pure) is drawn only while it is shown, as Charts is (`drawBills`, from
`showTab` whenever `billsKey`, the side, the bill and `notes`, has changed since it was last drawn). Under its heading,
`#bills-level` ("Bills of": Federal | State, a press `go({ level })` in place of the step). The state side is one
sentence, "State bills are coming later." (`STATE_LATER`), until the owner chooses a state source; nothing of Open States
is read. The federal side reads `bills/federal-<congress>.json` (`loadBills`, the export's `files.bills`, asked for the
first time it is shown): GovInfo's Bill Status for the Congress's money bills, as src/billstatus.mjs selected them. With
no `files.bills` it says "Coming soon: bills in Congress, each linked to its official record on GovInfo.gov."
(`FEDERAL_LATER`), and a file that cannot be loaded says so (`FEDERAL_FAILED`).

- **The list** (`#bills-index`): the lead (`leadOf`: which bills these are, in 25 words or fewer); `#bills-search`
  ("Find a bill by number or title": a number as it is written, "1968", "H.R. 1968", "hr1968", "S 5", or else every word
  in the title, `matches`; not in the address); the count, an amount whose pop-up (`countPart`) says it is calculated by
  OpenGov from its saved copy, gives the files GovInfo's listings named, those read and those kept, the export's
  `selection` in its own words, the saved files, and the eight listings as the requests ("{n} bills", "{n} of {N} bills"
  while filtered); `As saved {day}`; and the tags `Counts calculated by OpenGov` (rule `calc`) and `Stage: OpenGov's
  reading of the actions` (rule `scope`, its note the stage rule in OpenGov's words, sentence by sentence, from law down:
  `STAGES`, which test/site-bills.test.mjs holds to the action types and codes of the export's `stage_rule`). Then
  `#bills-filters`, a group a row (Stage, Committee: Appropriations, Budget, Ways and Means, Finance by their committee
  codes, `GROUPS`; Sponsor: the party letter Bill Status gives; CBO: has a CBO cost estimate), a chip a button
  (`[data-filter]`: `stage:law`, `committee:budget`, `party:D`, `cbo`, `aria-pressed`), each only where a bill of the file
  has it (`filtersOf`); any chip of a group, and every group with one pressed (`passes`); kept in the tab, not the address.
  Then `#bills-list`, newest latest action first, the first 100 (`PAGE`; "Show more bills" adds 100 and focuses the first
  added): a row a link (`a.bill-row`, its address the bill's), its number ("H.R. 1968"), its title as printed (two lines
  at most), and its stage with its day ("Became law · Mar 15, 2025"), its laws (a law Bill Status lists that no action of
  the bill records is followed by "listed by Bill Status; this bill's actions do not record it"), its sponsor as printed, its money
  committees and "CBO estimate". Never a count of anything but the bills.
- **A bill's page** (`#bill-page`, `billView`), in place of the list, the side's toggle hidden: a press on a row is
  `go({ bill })`, a step, at the top of the page with its heading (`h3#bill-h`) focused, the window named "{H.R. 1968} ·
  Bills · OpenGov"; Back closes it; "‹ All bills" is a step back to the list, the focus on the bill's row. It holds its
  number and Congress, its title, its stage and day (an amount that opens its pop-up) with the stage's tag and its laws
  ("Public Law 119-21"); its sponsor, the day introduced and the chamber, its cosponsors (an amount, with
  `Cosponsors calculated by OpenGov`: those not withdrawn, as Congress.gov counts them), its committees as Bill Status
  names them with their chambers, its policy area; CBO's estimates, each a link only, "CBO cost estimate, {day}, {version}
  ↗" with its title as printed under it (the day is Washington's of the moment Bill Status gives in UTC,
  `washingtonDay`; nothing of an amount is ever read); "Newest text on GovInfo.gov ↗", its record "Its Bill Status
  record on GovInfo.gov ↗" (the export's `verify_url`) and "Where this page comes from"; the actions, oldest first, the
  one that decides its stage on its day marked (a filled dot, and words for a screen reader). The stage, the cosponsors
  and "Where this page comes from" open the bill's pop-up (`billSheet`): the stage, its day, "Stage: OpenGov's reading",
  the cosponsors counted by OpenGov, the minute GovInfo's listing gives the file, the source, the saved rows and their
  sha256, and its GovInfo XML as the request.
- Words Bill Status prints (a title, a sponsor, an action, a committee, a CBO estimate's title and version) are shown as
  printed, any HTML entity left in them written as its character (`printed`), in elements of the class `printed`: they
  are Bill Status's sentences, not OpenGov's, so the 25-word rule of the page's tests leaves them out.
- The sources line names GovInfo while the federal bills are drawn.

## Keyboard and screen readers

Every control is a native button, link, input or select, or a `<summary>`, so it is reached by Tab and pressed by Enter
or Space; the chart is a slider (see "The plot"). The bar, in order: the name, the four sections, About, then ‹, the
year and ›; then the second row's views. A section or view chosen there opens its tab, scrolls to the top and focuses
the tab's heading. On Charts the order is the spec's (§3, S9): the list's toggle, the search, the list (each category's
summary and ⓘ, each row and its ⓘ), the chips' ×, the download, the views, the options, "Show all", the chart, "Data
table for this chart", then the values pinned, the lines, the legend's ⓘ and the tags. Below 1100 pixels "+ Data" comes
first, and the list is a sheet that keeps the focus (see "The list of every series").

The focus is never lost to a drawing (web/charts-page.js `focusKey`, `restoreFocus`). Each drawing of Charts makes the
views' buttons, the chips, the values pinned, the lines (and a phone's "Terms ({n})"), the legend, the tags and what the
empty chart says again; a button there that had the focus, pressed from the keyboard or before the window was resized
or a file arrived, gives it to the same button made again (found by `data-by`, `data-line`, `data-suggest` or its name,
else by its place). A press that takes its own button away says where the focus goes instead (`refocusAfter`, settled
at the next drawing only while the focus is still on that button or was lost with it): a chip's × to the next chip's ×,
or the one before, and with none left to where a series is chosen (the search; "Show the list" while the list is
collapsed; "+ Data" on a phone); "Show all", Unpin and "Add {short}" to the chart. Elsewhere: a copy of "Show amounts as"
beside a chart since 1940, and Federal | State on Bills, are made again when pressed, and the button pressed keeps the
focus; ‹ or › pressed onto the first or last year is disabled under the focus, which goes to the year.

A pop-up (`#sheet`, `role=dialog`, `tabindex=-1`) takes the focus when it opens, so the keyboard and a screen reader are
in it; Escape or its × closes it and gives the focus back to the button that opened it (`sheetFrom`; a pop-up opened from
inside one keeps the first one's button). Closed by any other control, it leaves the focus on that control.

For a screen reader: the Charts heading is read where the tab opens; the list's toggle says what it does and, collapsed,
how many series are chosen; the chart is a slider whose words (`aria-valuetext`) are the values at the keyboard's place
from the first drawing, with who held office where the ribbons are drawn; "Data table for this chart" moves the focus to
a table of what is drawn (a caption, a column head a series, a row head a period); a chip's publisher is read on a
phone too, though not drawn there. The tags' notes, like every sentence of OpenGov's in view, are 25 words a sentence or
fewer (tested on Charts, the Bills tab and About's ways of showing amounts).

## Pictures

Each headline number has a line under it (`svg.spark`, web/chart-draw.js `spark`, web/perspective.js `sparkOf`): every
finished year of the index, converted as the number is, zero at its bottom, a gap where a year cannot be converted, and
the year on show a dot when it is finished. The year in progress is never on it. The chart of the gap has its amounts up
the side from zero (`yTicks`; "$4T", "20%", "$20K"), and a label at the widest gap of the years drawn, as shown
("Widest: $3.13T, 2020"), a button that opens that year's gap; `placeLabels` puts it where it is clear of both lines.
The rate chart's two labels use it too (web/interest-views.js `rateChart`).

## Sources line

The footer names the sources of the tab on show, one pill each (Treasury, OMB, CBO, BEA, BLS, Census, Fed Board, FHFA,
USAspending.gov; on Charts, while who held office is drawn, House Historian, Senate and NARA; on Bills, GovInfo), with the full words in the
pill's title. On Charts the Treasury, BEA, BLS and Census pills name the publisher alone (`census_series` for the Census Bureau's series: its retail sales are not its population estimates). Each drawing adds what it draws on to its own tab's set (`use(tab, key)`); the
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
| `chart-draw.js` | where the points, lines, labels, seams and steps of a chart go; `logFrame`, a plot on a log scale |
| `history-views.js` | the gap since 2015 or since 1940, the cards of the years before 2015, the charts since 1940 |
| `debt-views.js`, `interest-views.js`, `trust-views.js`, `outlook-views.js` | what each of those tabs shows |
| `perspective.js` | what "Show amounts as" gives, and the words about how each amount was converted |
| `state-views.js` | the state diagrams, map notes and pop-ups |
| `charts-views.js` | what the Charts tab draws and where (pure) |
| `charts-by.js` | what Year by year draws (pure): its lines, styles (`STYLES`, shared with By president), tags and pop-ups; Over time's 12-month totals and their pop-up |
| `charts-terms.js` | who held office over Over time (pure): the ribbons' segments and words, the tooltip, the pop-ups, the values pinned, the tags; and the By president view: `baseOf`, `presidentModel`, its lines, chips, tags and pop-ups |
| `charts-page.js` | the Charts tab, drawn: the list, chips, options, plot, pointer, keyboard, drag, values pinned, table and download, and the focus kept across a drawing |
| `bills-views.js` | what the Bills tab shows (pure): the list, its filters, search and count, a bill's page, the tags and pop-ups |
| `map.js`, `map-draw.js` | loading the outlines (CDN), and drawing the maps from them |
| `county-outlines-2023.json` | the few county outlines the CDN file lacks |

## Tests

`test/site*.test.mjs` check the site against `data/export/` and made-up data, without a browser:
`site-route.test.mjs` the address, `site-about.test.mjs` the About tab, `site-info.test.mjs` the ⓘ, the tags and their
rules over every view of Overview, every year of the Debt and Interest tabs, every year and fund of Trust funds, every
way of showing amounts on Outlook and every year of States, `site-page.test.mjs` the page itself (its
own script run against stand-ins for the browser, the history, the address and `localStorage` included: every ⓘ and tag
on Overview, Debt, Interest, Trust funds, Outlook, States and Charts, the words in view with every note closed, at most 25 words to a sentence outside a note,
the copies of "Show amounts as"; the Charts tab, with stand-ins for `Blob` and `URL.createObjectURL`: none of the
controls the owner had removed, its side panel, search and rows, the list collapsed and kept in the browser (and a
browser that keeps nothing), the phone's sheet and its focus, the options shown only while they apply, the download,
the table for a screen reader, the default chart, drag to zoom by mouse, finger and keyboard, "Show all", an old link's
years as a zoom and a period outside the data, Year by year (its view, the suggestion, its lines, marks, table, CSV and
pop-ups), 12-month totals, the log scale and who held office (each offered exactly while it applies, its address, its
tags and pop-ups, and a new tab; the ribbons' segments, words, tooltip, pop-ups and rows pinned; an export without
`files.terms`), By president (the view, the suggestion, its lines, chips, party buttons and phone's "Terms ({n})", the
table, the CSV, the values pinned and their pop-ups, a drag; no average, rank or party total in view), its address
opened again in a new tab drawing the same chart, every tag's note in sentences of 25 words or fewer, and the keyboard
(a view's button keeping the focus, a chip's × giving it to the next chip or to where a series is chosen, "Show all",
Unpin and "Add" to the chart); a pop-up taking the focus and giving it back; the year control and the copies of "Show
amounts as" keeping the focus), `site-charts.test.mjs` the Charts model (Year by year's, 12-month
totals', the log scale's, who held office's and By president's too) on a made-up catalog of every frequency and a
made-up terms file, and on the real `data/export/charts/` (a series' ⓘ never making a sentence of the site's past 25
words), and one file for each view. `site-bills.test.mjs` the Bills
tab's model (its stages held to the export's rule, the filters, the search, the order, a bill's page and its pop-ups, CBO's
estimates as links only) on a made-up file and on the real `data/export/bills/`; `site-page.test.mjs` the tab itself
(Federal | State in place of the step, keeping the focus, the list, its filters, search and "Show more bills", a bill's
page as a step and Back, a bill the data does not have, an export with no bills file or one that cannot be loaded, never
a CBO amount).

What the stand-ins cannot show, a browser does: the review of 14 December 2026 (S9) took every tab and chart view at
1440 and 390 pixels, with notes closed and open, in headless Chrome, measured what is wider than the screen and every
sentence in view, walked each view of Charts, Bills and the bar with the keyboard only, and read the slider and the
table in Chrome's accessibility tree.
