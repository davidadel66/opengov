// Drawing charts, without drawing: where each point, line, label and step goes, worked out from the numbers.
// Nothing here touches the page, so test/site-chart.test.mjs runs it as it is. index.html turns what it returns into SVG.
// Pixel positions are numbers; a path is the text of an SVG path, to one decimal.

/** How wide a line of text may be, at most, in pixels: 0.63 of the font size for each character (system fonts on macOS take about 0.56). */
export const textWidth = (words, size) => words.length * 0.63 * size;

/**
 * The size of the chart of years across the page (the gap chart), for a page `width` wide in a window `windowHeight` high.
 * `labels` are the lines of words at the ends of the lines, as [words, font size]: the right margin is wide enough for the
 * widest of them. `seamRows` is how many rows of words over the plot mark a change of source: the top margin holds them.
 */
export function gapLayout(width, windowHeight, labels = [], seamRows = 0) {
  const W = Math.max(340, width);
  // The right margin holds the labels at the ends of the lines. A label such as "Out $7.40T" starts 12 pixels right of its point and is about 85 wide; a margin of 92 cut it off.
  const need = Math.max(0, ...labels.map(([words, size]) => 12 + textWidth(words, size) + 4));
  // On a phone (under 760 pixels) it is 300 high; wider, half the window's height, from 300 to 520.
  return { width: W, height: W < 760 ? 300 : Math.round(Math.min(520, Math.max(300, windowHeight * 0.5))), margin: { l: Math.max(16, W * 0.03), r: Math.max(112, W * 0.09, need), t: 24 + SEAM_ROW * seamRows, b: 34 } };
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
