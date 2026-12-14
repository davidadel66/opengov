// Drawing charts, without drawing: where each point, line, label and step goes, worked out from the numbers.
// Nothing here touches the page, so test/site-chart.test.mjs runs it as it is. index.html turns what it returns into SVG.
// Pixel positions are numbers; a path is the text of an SVG path, to one decimal.

/** How wide a line of text may be, at most, in pixels: 0.63 of the font size for each character (system fonts on macOS take about 0.56). */
export const textWidth = (words, size) => words.length * 0.63 * size;

/**
 * The size of the chart of years across the page (the gap chart), for a page `width` wide in a window `windowHeight` high.
 * `labels` are the lines of words at the ends of the lines, as [words, font size]: the right margin is wide enough for the
 * widest of them. `seamRows` is how many rows of words over the plot mark a change of source: the top margin holds them.
 * `side` is the width of the widest amount up the side: the left margin holds it, 10 pixels from the plot.
 */
export function gapLayout(width, windowHeight, labels = [], seamRows = 0, side = 0) {
  const W = Math.max(340, width);
  // The right margin holds the labels at the ends of the lines. A label such as "Out $7.40T" starts 12 pixels right of its point and is about 85 wide; a margin of 92 cut it off.
  const need = Math.max(0, ...labels.map(([words, size]) => 12 + textWidth(words, size) + 4));
  // On a phone (under 760 pixels) it is 300 high; wider, half the window's height, from 300 to 520.
  return { width: W, height: W < 760 ? 300 : Math.round(Math.min(520, Math.max(300, windowHeight * 0.5))), margin: { l: Math.max(16, W * 0.03, side ? Math.ceil(side) + 10 : 0), r: Math.max(112, W * 0.09, need), t: 24 + SEAM_ROW * seamRows, b: 34 } };
}

/** A round step for the amounts up the side of a chart: 1, 2 or 5 times a power of ten, so that about `count` steps span `span`. */
export function niceStep(span, count = 4) {
  if (!(span > 0)) return 1;
  const raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * mag).find((x) => x >= raw * (1 - 1e-9));
}
/** The next round step after `step`: 1 to 2, 2 to 5, 5 to 10. */
const nextStep = (step) => { const mag = 10 ** Math.floor(Math.log10(step) + 1e-9), k = Math.round(step / mag); return (k < 2 ? 2 : k < 5 ? 5 : 10) * mag; };
/**
 * The amounts up the side of a plot (`f`, a frame) whose values run from `low` to `high`: every multiple of a round step
 * between them, zero among them where it is in range, each { value, y }. A step whose amounts would be closer than
 * `gap` pixels up the side (a row of text) gives way to the next larger one, so no two amounts touch.
 */
export function yTicks(f, low, high, { gap = 18, count = 4 } = {}) {
  if (!(high > low)) return [{ value: low, y: f.y(low) }];
  let step = niceStep(high - low, count);
  while (Math.abs(f.y(low) - f.y(low + step)) < gap) step = nextStep(step);
  const out = [];
  for (let k = Math.ceil(low / step - 1e-9); k * step <= high * (1 + 1e-12) + 1e-9; k++) { const value = Number((k * step).toPrecision(12)); out.push({ value, y: f.y(value) }); }
  return out;
}

/**
 * A sparkline: one value a year in a box `width` by `height` (`pad` inside its edges), zero at the bottom where every value
 * is above zero (the axis always includes zero), a null a gap in the line. Returns the box, each point ({ x, y } or y
 * null), the line in runs (segments), and where zero is.
 */
export function spark(values, { width = 120, height = 28, pad = 3 } = {}) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const low = Math.min(0, ...nums), high = Math.max(0, ...nums);
  const span = high - low || 1;
  const x = (i) => pad + (values.length > 1 ? (i / (values.length - 1)) * (width - 2 * pad) : (width - 2 * pad) / 2);
  const y = (v) => pad + (1 - (v - low) / span) * (height - 2 * pad);
  const points = values.map((v, i) => ({ x: x(i), y: typeof v === 'number' && Number.isFinite(v) ? y(v) : null, i }));
  return { width, height, points, runs: segments(points), zero: y(0), low, high };
}

/**
 * Labels placed inside a box (`bounds`: left, right, top, bottom) without touching one another or what must stay clear
 * (`avoid`: boxes { left, right, top, bottom }; lines(), below, turns a chart's lines into such boxes). Each label is
 * { width, height, spots }: `spots` are the places it may go, best first, each { x, y (the baseline), anchor ('start',
 * 'middle' or 'end') }. A spot is moved across only as far as keeps the label in the box. A label takes the first spot
 * inside the box where it is clear; where none is, the one inside that meets the fewest (the first of those). Returns
 * each label with its `x` (its left edge, anchored at the start), `y` and `box`, in the order given.
 */
export function placeLabels(labels, bounds, avoid = []) {
  const taken = [...avoid];
  const meets = (b) => taken.some((o) => o.left < b.right && b.left < o.right && o.top < b.bottom && b.top < o.bottom);
  return labels.map((l) => {
    const w = l.width, h = l.height;
    const at = (spot) => {
      let left = spot.anchor === 'middle' ? spot.x - w / 2 : spot.anchor === 'end' ? spot.x - w : spot.x;
      left = Math.max(bounds.left, Math.min(left, bounds.right - w));
      return { left, right: left + w, top: spot.y - h * 0.8, bottom: spot.y + h * 0.25, y: spot.y };
    };
    const inside = (b) => b.top >= bounds.top && b.bottom <= bounds.bottom;
    const boxes = l.spots.map(at), within = boxes.filter(inside);
    const hits = (b) => taken.filter((o) => o.left < b.right && b.left < o.right && o.top < b.bottom && b.top < o.bottom).length;
    const box = within.find((b) => !meets(b)) ?? within.reduce((a, b) => (a && hits(a) <= hits(b) ? a : b), null) ?? boxes[0];
    taken.push(box);
    return { ...l, x: box.left, anchor: 'start', y: box.y, box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom } };
  });
}
/** The places a line ({ x, y } points, y null for a gap) passes through, as small boxes every few pixels, for placeLabels() to keep clear of. */
export function lines(...paths) {
  const out = [];
  for (const pts of paths) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (a.y === null || b.y === null || a.y === undefined || b.y === undefined) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3));
    for (let k = 0; k <= n; k++) { const x = a.x + ((b.x - a.x) * k) / n, y = a.y + ((b.y - a.y) * k) / n; out.push({ left: x - 2, right: x + 2, top: y - 2, bottom: y + 2 }); }
  }
  return out;
}

/**
 * Where the words of each change of source go over a chart's plot (`f`, a frame `width` wide, words `size` pixels high):
 * a hairline halfway between the two years, and its words either side of it on the seam's own row, the longer words
 * (`left`, `right`) where they fit on the chart, else the shorter (`short`), else none. Returns { x, y, left, right } each.
 */
export const SEAM_ROW = 16; // pixels from one row of words over a plot to the next: a line of 13-pixel text is about 15 high
export function seamPlaces(seams, f, width, size) {
  const fits = (x, words, side) => !words || (side < 0 ? x - 5 - textWidth(words, size) >= 0 : x + 5 + textWidth(words, size) <= width);
  return seams.map((s) => {
    const x = f.between(...s.at), y = 14 + SEAM_ROW * s.row;
    const [left, right] = fits(x, s.left, -1) && fits(x, s.right, 1) ? [s.left, s.right] : (s.short ?? [null, null]).map((w, k) => (fits(x, w, k ? 1 : -1) ? w : null));
    return { x, y, left: left ?? null, right: right ?? null };
  });
}

/**
 * Two labels on top of one another at `a` and `b` (pixels down) need `gap` between them. When they are closer, both move
 * apart by the same amount, each staying on its own side of the middle, so each stays nearer its own point than the other's.
 */
export function spread(a, b, gap) {
  if (Math.abs(b - a) >= gap) return [a, b];
  const mid = (a + b) / 2, half = gap / 2, down = b > a || (b === a);
  return down ? [mid - half, mid + half] : [mid + half, mid - half];
}

/**
 * The plot inside a chart: `x` and `y` are the ranges of the values drawn across and up, as [low, high]. Returns the
 * functions that place a value, the plot's edges, and `between(a, b)`, the place halfway between two values across
 * (where a change of source is marked).
 */
export function frame({ width, height, margin: m, x: [x0, x1], y: [y0, y1] }) {
  const across = width - m.l - m.r, up = height - m.t - m.b;
  const x = (v) => m.l + ((v - x0) / (x1 - x0)) * across;
  const y = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * up;
  return { width, height, margin: m, x, y, domain: [x0, x1], left: m.l, right: width - m.r, top: m.t, bottom: height - m.b, between: (a, b) => (x(a) + x(b)) / 2 };
}

/**
 * The plot inside a chart on a log scale (spec §4.3 of the navigation spec): as `frame`, but up the side each power of ten
 * takes the same height, so equal steps are equal ratios. `y` is the range of values, [low, high], both above zero.
 * `log` says so. The charts that draw on `frame` are unchanged.
 */
export function logFrame({ width, height, margin, x, y: [y0, y1] }) {
  const f = frame({ width, height, margin, x, y: [Math.log10(y0), Math.log10(y1)] });
  return { ...f, y: (v) => f.y(Math.log10(v)), log: true };
}
/** 1, 2 and 5 times each power of ten from the one below `lo` to the one above `hi`, in order. */
function marks125(lo, hi) {
  const out = [];
  for (let k = Math.floor(Math.log10(lo)) - 1; k <= Math.ceil(Math.log10(hi)) + 1; k++) for (const m of [1, 2, 5]) out.push(Number((m * 10 ** k).toPrecision(12)));
  return out;
}
/**
 * The range up the side of a log panel drawing `values` (all above zero): out to the 1, 2 or 5 times a power of ten at or
 * below the lowest and at or above the highest, as a linear panel's range runs out to its round steps; one value alone,
 * to the marks either side of it. [low, high].
 */
export function logRange(values) {
  const lo = Math.min(...values), hi = Math.max(...values), ms = marks125(lo, hi);
  let i = ms.findLastIndex((v) => v <= lo * (1 + 1e-12)), j = ms.findIndex((v) => v >= hi * (1 - 1e-12));
  if (j <= i) { i -= 1; j += 1; }
  return [ms[i], ms[j]];
}
/**
 * The amounts up the side of a log plot (`f`, from logFrame) whose values run from `low` to `high`: the 1, 2 and 5 times a
 * power of ten between them, thinned so that no two are closer than `gap` pixels, the 1s kept first, then the 2s, then
 * the 5s (each lowest first). Each { value, y }, lowest first.
 */
export function logTicks(f, low, high, gap = 18) {
  const all = marks125(low, high).filter((v) => v >= low * (1 - 1e-12) && v <= high * (1 + 1e-12));
  const lead = (v) => Math.round(v / 10 ** Math.floor(Math.log10(v) + 1e-12));
  const kept = [];
  for (const m of [1, 2, 5]) for (const v of all.filter((x) => lead(x) === m)) if (kept.every((k) => Math.abs(f.y(k) - f.y(v)) >= gap)) kept.push(v);
  return kept.sort((a, b) => a - b).map((value) => ({ value, y: f.y(value) }));
}

const at = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
/** A line through points ({ x, y } in pixels), in order. */
export const path = (points) => points.map((p, i) => `${i ? 'L' : 'M'}${at(p)}`).join('');
/** The shape between two lines over the same places across: along `upper`, back along `lower`, closed. */
export const area = (upper, lower) => `${path(upper)}${[...lower].reverse().map((p) => `L${at(p)}`).join('')}Z`;

/**
 * A line cut into the runs that are drawn alike. A stretch between two points is dashed when either point is marked
 * (`marked(point, i)`, for example a projected year), so the dashes run exactly over the marked points and the step
 * into them. A point with no value (`y` null) is a gap: the line stops there and starts again after it. Neighbouring
 * runs share their end point, so the line has no break where the drawing changes.
 */
export function segments(points, marked = () => false) {
  const runs = [];
  let run = null;
  points.forEach((p, i) => {
    if (p.y === null || p.y === undefined || Number.isNaN(p.y)) { run = null; return; }
    const prev = points[i - 1];
    if (!run || prev.y === null || prev.y === undefined) { run = { dashed: null, points: [p] }; runs.push(run); return; }
    const dashed = Boolean(marked(prev, i - 1) || marked(p, i));
    if (run.dashed === null) run.dashed = dashed;
    else if (run.dashed !== dashed) { run = { dashed, points: [prev] }; runs.push(run); }
    run.points.push(p);
  });
  // A point standing alone is drawn as it is marked.
  for (const r of runs) if (r.dashed === null) r.dashed = Boolean(marked(r.points[0], points.indexOf(r.points[0])));
  return runs;
}

/**
 * Which values get a label along the bottom of a chart `width` wide: about one every 90 pixels, at least three, evenly
 * spaced, and always the last (the newest year).
 */
export function ticks(values, width) {
  const step = Math.ceil(values.length / Math.max(3, Math.floor(width / 90)));
  const last = values.length - 1;
  return values.filter((v, i) => i % step === last % step);
}

/**
 * The index of the value nearest to the place `px` across the frame, measured in the values' own units (years), so that
 * a place exactly halfway between two years is halfway in years too. Halfway, the later one. Off either end, the end one.
 */
export function nearest(f, values, px) {
  const [x0, x1] = f.domain;
  const d = ((px - f.left) / (f.right - f.left)) * (x1 - x0);
  let best = 0;
  values.forEach((v, i) => { if (Math.abs(v - x0 - d) <= Math.abs(values[best] - x0 - d)) best = i; });
  return best;
}

// ---- Charts across calendar time (the Charts tab, web/charts-views.js) ----
// Time across these charts is in days since 1 January 1970, so a fiscal year, a quarter, a month and a day each take
// their true width.

/**
 * Panels stacked on one time axis: each `height` high, `tops[i]` pixels of room over panel i (its words) and `gap`
 * between two, all `width` wide with the margins `margin.l` and `margin.r`. `x` is the days the chart spans and `ys[i]`
 * the range of values of panel i; `logs[i]` says panel i is on a log scale. Returns each panel's frame (frame, or
 * logFrame for a log panel), which share their `x`.
 */
export function timeFrame({ width, margin, tops, height, gap, x, ys, logs = [] }) {
  let at = 0;
  return ys.map((y, i) => {
    at += tops[i] ?? 0;
    const top = at, f = (logs[i] ? logFrame : frame)({ width, height: top + height, margin: { l: margin.l, r: margin.r, t: top, b: 0 }, x, y });
    at += height + gap;
    return f;
  });
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayNumber = (y, m) => Date.UTC(y, m - 1, 1) / 864e5;
/**
 * The marks along the bottom of a chart that spans the days `d0` to `d1` across `width` pixels: the first of January of
 * every 1, 2, 5, 10, 20, 25, 50 or 100 years, the smallest step that leaves about 90 pixels a year label (spec §8.4).
 * Where fewer than two years fit in the span, the first of every 1, 2, 3 or 6 months ("Jan 2026"); where fewer than two
 * months fit (a chart zoomed to a few weeks), a day every 1, 2, 7 or 14 days ("Mar 5"), at least 60 pixels apart, the
 * weekly marks on Mondays. Each { day, text }.
 */
export function dateTicks(d0, d1, width, size = 12) {
  const y0 = new Date(d0 * 864e5).getUTCFullYear(), y1 = new Date(d1 * 864e5).getUTCFullYear();
  const perDay = width / Math.max(1, d1 - d0);
  const room = Math.max(90, textWidth('0000', size) + 12);
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => s * 365.2425 * perDay >= room) ?? 100;
  const years = [];
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const d = dayNumber(y, 1); if (d >= d0 && d <= d1) years.push({ day: d, text: String(y) }); }
  if (years.length >= 2 || step > 1) return years;
  const wide = Math.max(90, textWidth('Jan 2026', size) + 12);
  const months = [1, 2, 3, 6].find((m) => m * 30.44 * perDay >= wide) ?? 12;
  const out = [];
  for (let y = y0; y <= y1; y++) for (let m = 1; m <= 12; m += months) { const d = dayNumber(y, m); if (d >= d0 && d <= d1) out.push({ day: d, text: `${MONTH_SHORT[m - 1]} ${y}` }); }
  // A day every n days, counted from a Monday (day 4 since 1 January 1970, a Thursday), so 7 and 14 fall on Mondays; where
  // not even 14 days are 60 pixels wide the span is too long for days, and keeps its one month or year.
  const n = [1, 2, 7, 14].find((k) => k * perDay >= Math.max(60, textWidth('Mar 25', size) + 12));
  if (out.length >= 2 || n === undefined) return out.length ? out : years;
  const days = [];
  for (let d = Math.ceil((d0 - 4) / n) * n + 4; d <= d1; d += n) { const t = new Date(d * 864e5); days.push({ day: d, text: `${MONTH_SHORT[t.getUTCMonth()]} ${t.getUTCDate()}` }); }
  return days.length ? days : out.length ? out : years;
}

/**
 * A flow drawn as steps (spec §8.4): each point a level line across its period, from `x0` to `x1` (pixels) at `y`, and
 * a riser to the next where the two periods meet. A point with no value (`y` null), or a period that does not meet the
 * next, starts the line again.
 */
export function stepPath(steps) {
  let d = '', prev = null;
  for (const s of steps) {
    if (s.y === null || s.y === undefined) { prev = null; continue; }
    const meets = prev && Math.abs(prev.x1 - s.x0) < 0.75;
    d += meets ? `V${s.y.toFixed(1)}H${s.x1.toFixed(1)}` : `M${s.x0.toFixed(1)},${s.y.toFixed(1)}H${s.x1.toFixed(1)}`;
    prev = s;
  }
  return d;
}

/**
 * A bridge, drawn as steps: each item adds its amount (`sign` 1, the default) or takes it away (`sign` -1), and starts
 * where the one before it ended, the first at zero. Amounts are added in whole cents, so the end is exact.
 * Returns each item with where it starts and ends (`from`, `to`), the end, and the lowest and highest point reached.
 */
export function steps(items) {
  let now = 0, low = 0, high = 0;
  const out = items.map((item) => {
    const from = now;
    now += Math.round(item.value * 100) * (item.sign ?? 1);
    low = Math.min(low, now); high = Math.max(high, now);
    return { ...item, from: from / 100, to: now / 100 };
  });
  return { steps: out, end: now / 100, low: low / 100, high: high / 100 };
}
