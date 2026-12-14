// The geometry of the site's charts: web/chart-draw.js, which works out where every point, line, label and step goes,
// checked on made-up series and on the real index (data/export/index.json) at the widths a reader uses.
// index.html draws what chart-draw.js returns; test/site-page.test.mjs checks the drawing on the page itself.
// Nothing here expects a particular amount, year or number of years from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { gapLayout, frame, logFrame, logRange, logTicks, timeFrame, path, area, segments, ticks, nearest, steps, spread, textWidth, seamPlaces, SEAM_ROW, niceStep, yTicks, spark, placeLabels, lines } from '../web/chart-draw.js';
import { historyModel, gapAxisWords, hasHistory } from '../web/history-views.js';
import { sparkOf, modesOn, convert } from '../web/perspective.js';

// Stand-ins for the few browser objects the view code touches (a link in a pop-up, the page's colours): the chart of the gap's view is built here.
class El { constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {} append(...kids) { this.children.push(...kids); } }
globalThis.Node ??= El;
globalThis.document ??= { createElement: (tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {} };
globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '#ff5d6c' });

const root = new URL('../', import.meta.url);
const index = JSON.parse(readFileSync(new URL('data/export/index.json', root), 'utf8'));
const css = /<style>([\s\S]*?)<\/style>/.exec(readFileSync(new URL('index.html', root), 'utf8'))[1];
// Node cannot measure text. The year labels are set in the size the stylesheet gives the chart's text, and a digit is
// allowed 0.63 of that size (Chrome on macOS draws one in 0.56; other system fonts are wider), as in test/site-page.test.mjs.
const LABEL_SIZE = Number(/#trend text \{[^}]*font-size: (\d+)px/.exec(css)[1]);
const widthOf = (label) => String(label).length * 0.63 * LABEL_SIZE;
const WIDTHS = [340, 390, 760, 1280];
const HEIGHTS = [500, 900, 1400]; // the window's height sets the chart's

/** A made-up series of years, with amounts that rise and fall, and every year from `from` to `to`. */
const madeUp = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ year: from + i, a: 1000 + 400 * Math.sin(i / 3) + 20 * i, b: 800 + 300 * Math.cos(i / 4) + 15 * i }));
/** The chart of a series as the page lays out the gap chart: the frame, and each line's points. */
function chart(rows, width, height, keys = ['a', 'b']) {
  const { width: W, height: H, margin } = gapLayout(width, height);
  const years = rows.map((r) => r.year);
  const f = frame({ width: W, height: H, margin, x: [years[0], years.at(-1)], y: [0, Math.max(...rows.flatMap((r) => keys.map((k) => r[k]))) * 1.08] });
  return { f, years, W, lines: keys.map((k) => rows.map((r) => ({ x: f.x(r.year), y: f.y(r[k]), year: r.year }))) };
}
/** The series of the real gap chart: every finished fiscal year in the index, money out and money in. */
const real = index.fiscal_years.filter((y) => y.complete).map((y) => ({ year: y.fiscal_year, a: y.outlays, b: y.receipts }));

/** What is wrong with a chart's geometry: points outside the plot, year labels that overlap or are missing the newest, the pointer. */
function problemsOf({ f, years, W, lines }, where) {
  const problems = [];
  for (const line of lines) for (const p of line) if (!(p.x >= f.left && p.x <= f.right && p.y >= f.top && p.y <= f.bottom)) problems.push(`${where}: ${p.year} is drawn at ${p.x.toFixed(1)},${p.y.toFixed(1)}, outside the plot ${f.left.toFixed(1)}–${f.right.toFixed(1)} by ${f.top}–${f.bottom}`);
  const labels = ticks(years, W);
  if (labels.at(-1) !== years.at(-1)) problems.push(`${where}: the newest year, ${years.at(-1)}, has no label`);
  // Labels are centred on their year. Two neighbours overlap when their centres are closer than half of each, plus a gap of 4 pixels.
  labels.forEach((y, i) => { if (i && f.x(y) - f.x(labels[i - 1]) < widthOf(y) / 2 + widthOf(labels[i - 1]) / 2 + 4) problems.push(`${where}: the labels ${labels[i - 1]} and ${y} overlap (${(f.x(y) - f.x(labels[i - 1])).toFixed(1)} pixels apart)`); });
  // The pointer, anywhere across the chart, picks the year whose point is nearest it.
  for (let px = 0; px <= W; px += 0.25) {
    const i = nearest(f, years, px), gap = Math.abs(f.x(years[i]) - px);
    if (years.some((y) => Math.abs(f.x(y) - px) < gap - 1e-6)) problems.push(`${where}: at ${px} the pointer picks ${years[i]}, a nearer year is ${years.find((y) => Math.abs(f.x(y) - px) < gap - 1e-6)}`);
    if (problems.length > 20) break;
  }
  for (const y of years) if (years[nearest(f, years, f.x(y))] !== y) problems.push(`${where}: pointing at ${y}'s own point picks another year`);
  return problems;
}

test('the real gap chart, at every width a reader uses: every point inside the plot, year labels that never overlap, and the pointer on the nearest year', () => {
  assert.ok(real.length >= 2, 'the index has fewer than two finished years');
  const problems = [];
  for (const width of WIDTHS) for (const height of HEIGHTS) problems.push(...problemsOf(chart(real, width, height), `${width} by ${height}`));
  assert.deepEqual(problems.slice(0, 8), []);
  // Nothing on it is marked yet, so no stretch of either line is dashed, and each is one run through every year.
  for (const line of chart(real, 1280, 900).lines) assert.deepEqual(segments(line).map((r) => [r.dashed, r.points.length]), [[false, real.length]]);
});

test('the real gap chart with CBO\'s projection, in dollars and as a share of GDP, at every width: dashed exactly over the projected years and the step into them, every point inside the plot, year labels that never overlap, and the change to the projection between the newest finished year and the first projected one', (t) => {
  const PR = index.files?.projections ? JSON.parse(readFileSync(new URL(`data/export/${index.files.projections}`, root), 'utf8')) : null;
  if (!PR) return t.skip('there is no projections.json');
  const year = JSON.parse(readFileSync(new URL(`data/export/fiscal-years/${index.default_fiscal_year}.json`, root), 'utf8'));
  const newest = real.at(-1).year, problems = [];
  for (const mode of ['dollars', 'share']) {
    // In a share of GDP the chart's own years need perspective.json; without it only the projection (CBO's own shares) is drawn.
    const T = historyModel(index, null, year, mode, null, '2015', PR), projected = (i) => T.projected(i);
    assert.ok(T.rows.some((r, i) => projected(i)), `${mode}: no projection`);
    assert.deepEqual(T.rows.filter((r, i) => projected(i)).map((r) => r.fiscal_year), T.rows.slice(T.rows.findIndex((r, i) => projected(i))).map((r) => r.fiscal_year), `${mode}: a projected year among the chart's own`);
    assert.ok(T.rows.every((r, i) => projected(i) === r.fiscal_year > newest), `${mode}: projected years are not exactly those after ${newest}`);
    const seam = T.seams.find((s) => s.band);
    assert.deepEqual(seam.at, [newest, newest + 1], `${mode}: the change to the projection`);
    for (const key of ['outlays', 'receipts']) {
      const rows = T.rows.map((r, i) => ({ year: r.fiscal_year, a: T.points[i][key] })).filter((r) => r.a !== null);
      if (rows.length < 2) continue; // CBO can give a share for one year only
      for (const width of WIDTHS) {
        const c = chart(rows.map((r) => ({ year: r.year, a: r.a })), width, 900, ['a']);
        problems.push(...problemsOf(c, `${mode} ${key} at ${width}`));
        // Every stretch between two neighbouring years drawn is dashed exactly when either end is projected.
        const runs = segments(c.lines[0], (p) => p.year > newest);
        for (const run of runs) run.points.slice(1).forEach((p, k) => { if (run.dashed !== (p.year > newest || run.points[k].year > newest)) problems.push(`${mode} ${key} at ${width}: ${run.points[k].year} to ${p.year} is ${run.dashed ? '' : 'not '}dashed`); });
        const xs = c.lines[0].map((p) => p.x), at = c.lines[0].findIndex((p) => p.year > newest);
        if (at > 0 && !(xs[at - 1] < c.f.between(newest, newest + 1) && c.f.between(newest, newest + 1) < xs[at])) problems.push(`${mode} ${key} at ${width}: the change is not between ${newest} and ${newest + 1}`);
      }
    }
  }
  assert.deepEqual(problems.slice(0, 8), []);
});

test('made-up series from 2015 and from 1940 to a projection: every point inside the plot, labels that never overlap, the pointer on the nearest year', () => {
  const problems = [];
  for (const [from, to] of [[2015, 2026], [2015, 2027], [2015, 2036], [1940, 2026], [1940, 2036]]) for (const width of WIDTHS) problems.push(...problemsOf(chart(madeUp(from, to), width, 900), `${from}–${to} at ${width}`));
  assert.deepEqual(problems.slice(0, 8), []);
});

test('made-up frame: the ends of each range are the edges of the plot, and larger amounts are higher', () => {
  const f = frame({ width: 1000, height: 400, margin: { l: 30, r: 100, t: 20, b: 40 }, x: [1940, 2036], y: [-50, 450] });
  assert.deepEqual([f.x(1940), f.x(2036), f.y(450), f.y(-50)], [f.left, f.right, f.top, f.bottom]);
  assert.deepEqual([f.left, f.right, f.top, f.bottom], [30, 900, 20, 360]);
  assert.ok(f.y(100) < f.y(99), 'a larger amount is not higher');
  assert.ok(f.x(1977) < f.x(1978));
  // A change of source between two years is marked halfway between them: after the one, before the other.
  const seam = f.between(2014, 2015);
  assert.ok(f.x(2014) < seam && seam < f.x(2015), `the seam at ${seam} is not between 2014 (${f.x(2014)}) and 2015 (${f.x(2015)})`);
  assert.equal(nearest(f, [2014, 2015], seam), 1, 'exactly on the seam the pointer picks the later year');
  assert.equal(nearest(f, [2014, 2015], seam - 0.01), 0);
});

test('made-up lines: a path runs through its points in order, to one decimal, and an area runs along one line and back along the other', () => {
  const upper = [{ x: 10, y: 20.04 }, { x: 30.25, y: 5 }, { x: 50, y: 12.36 }], lower = [{ x: 10, y: 40 }, { x: 30.25, y: 35.55 }, { x: 50, y: 30 }];
  assert.equal(path(upper), 'M10.0,20.0L30.3,5.0L50.0,12.4');
  assert.equal(area(upper, lower), 'M10.0,20.0L30.3,5.0L50.0,12.4L50.0,30.0L30.3,35.5L10.0,40.0Z');
  assert.deepEqual(lower.map((p) => p.x), [10, 30.25, 50], 'drawing the area reordered the points it was given');
});

test('made-up segments: dashed exactly over the marked years and the step into them, a gap where a year has no value, and no break where the drawing changes', () => {
  const pts = madeUp(2015, 2036).map((r, i) => ({ x: i * 10, y: r.a, year: r.year }));
  const projected = (p) => p.year > 2026;
  const runs = segments(pts, projected);
  assert.deepEqual(runs.map((r) => [r.dashed, r.points[0].year, r.points.at(-1).year]), [[false, 2015, 2026], [true, 2026, 2036]]);
  // Every stretch between neighbouring years is drawn once, dashed exactly when either end is marked.
  const stretches = runs.flatMap((r) => r.points.slice(1).map((p, i) => [r.points[i].year, p.year, r.dashed]));
  assert.deepEqual(stretches, pts.slice(1).map((p, i) => [pts[i].year, p.year, projected(pts[i]) || projected(p)]));
  // A mark in the middle (a year from another source, say) dashes the stretches on both sides of it.
  assert.deepEqual(segments(pts.slice(0, 5), (p) => p.year === 2017).map((r) => [r.dashed, r.points.map((p) => p.year)]), [[false, [2015, 2016]], [true, [2016, 2017, 2018]], [false, [2018, 2019]]]);
  // A year with no value: the line stops before it and starts again after it.
  const holed = pts.slice(0, 6).map((p) => (p.year === 2018 ? { ...p, y: null } : p));
  assert.deepEqual(segments(holed).map((r) => r.points.map((p) => p.year)), [[2015, 2016, 2017], [2019, 2020]]);
  assert.deepEqual(segments([]), []);
  // Nothing marked: one solid run through every point, drawn as the plain path.
  assert.deepEqual(segments(pts).map((r) => [r.dashed, path(r.points)]), [[false, path(pts)]]);
});

test('made-up ticks: always the newest year, evenly spaced, and fewer on a narrow chart', () => {
  const years = madeUp(1940, 2036).map((r) => r.year);
  for (const width of WIDTHS) {
    const t = ticks(years, width);
    assert.equal(t.at(-1), 2036, `${width}`);
    const gaps = new Set(t.slice(1).map((y, i) => y - t[i]));
    assert.equal(gaps.size, 1, `${width}: labels are not evenly spaced: ${t}`);
    assert.ok(t.length >= 3 && t.length <= Math.max(3, Math.floor(width / 90)), `${width}: ${t.length} labels`);
  }
  assert.ok(ticks(years, 340).length < ticks(years, 1280).length);
  assert.deepEqual(ticks([2015, 2016], 1280), [2015, 2016]);
});

test('made-up steps: each step starts where the one before ended, amounts taken away go down, and the end is exact to the cent', () => {
  const { steps: out, end, low, high } = steps([{ label: 'deficit', value: 0.1 }, { label: 'loans', value: 0.2 }, { label: 'liabilities', value: 0.35, sign: -1 }, { label: 'cash', value: 1775357280733.87 }]);
  assert.deepEqual(out.map((s) => [s.label, s.from, s.to]), [['deficit', 0, 0.1], ['loans', 0.1, 0.3], ['liabilities', 0.3, -0.05], ['cash', -0.05, 1775357280733.82]]);
  assert.equal(end, 1775357280733.82); // 0.1 + 0.2 - 0.35 + … added as floating-point numbers would not land on the cent
  assert.deepEqual([low, high], [-0.05, 1775357280733.82]);
  assert.deepEqual(steps([]), { steps: [], end: 0, low: 0, high: 0 });
  // Ten steps of 7 cents end at 70 cents, and each lands on its cent: added as floating-point numbers, 0.07 × 3 is 0.21000000000000002.
  const seven = steps(Array.from({ length: 10 }, () => ({ value: 0.07 })));
  assert.deepEqual(seven.steps.map((s) => s.to), Array.from({ length: 10 }, (_, k) => ((k + 1) * 7) / 100));
  assert.equal(seven.end, 0.7);
});

test('the chart of the gap is 300 pixels high on a phone whatever the window\'s height, and half the window from 300 to 520 wider; each row of words over the plot adds to the top margin', () => {
  for (const height of HEIGHTS) {
    for (const width of [340, 390, 759]) assert.equal(gapLayout(width, height).height, 300, `${width} by ${height}`);
    for (const width of [760, 1280]) assert.equal(gapLayout(width, height).height, Math.round(Math.min(520, Math.max(300, height * 0.5))), `${width} by ${height}`);
  }
  assert.deepEqual([0, 1, 2].map((rows) => gapLayout(1280, 900, [], rows).margin.t), [24, 24 + SEAM_ROW, 24 + 2 * SEAM_ROW]);
  // A row of 13-pixel words is about 15.6 high: the rows do not touch.
  assert.ok(SEAM_ROW >= 13 * 1.2);
});

test('made-up seams: the longer words where both fit beside the hairline, else the shorter that fit, each seam on its own row over the plot', () => {
  const f = frame({ width: 400, height: 300, margin: { l: 16, r: 112, t: 24 + 2 * SEAM_ROW, b: 34 }, x: [1940, 2026], y: [0, 1] });
  const seams = [{ at: [2014, 2015], left: "OMB's Historical Tables", right: "Treasury's statements", short: ['OMB', 'Treasury'], row: 0 }, { at: [1947, 1948], left: null, right: "GDP: OMB's figures before 1948", short: [null, 'GDP before 1948: OMB'], row: 1 }];
  const places = seamPlaces(seams, f, 400, 13);
  assert.deepEqual(places.map((p) => [p.left, p.right, p.y]), [['OMB', 'Treasury', 14], [null, "GDP: OMB's figures before 1948", 14 + SEAM_ROW]]);
  assert.equal(places[0].x, f.between(2014, 2015));
  const wide = frame({ width: 1400, height: 300, margin: { l: 16, r: 112, t: 24, b: 34 }, x: [1940, 2026], y: [0, 1] });
  assert.deepEqual(seamPlaces(seams.slice(0, 1), wide, 1400, 13).map((p) => [p.left, p.right]), [["OMB's Historical Tables", "Treasury's statements"]]);
  // Where not even the shorter words fit, none.
  const tiny = frame({ width: 40, height: 300, margin: { l: 2, r: 2, t: 24, b: 34 }, x: [2014, 2015], y: [0, 1] });
  assert.deepEqual(seamPlaces(seams.slice(0, 1), tiny, 40, 13).map((p) => [p.left, p.right]), [[null, null]]);
  for (const p of places) for (const [w, side] of [[p.left, -1], [p.right, 1]]) if (w) assert.ok(side < 0 ? p.x - 5 - textWidth(w, 13) >= 0 : p.x + 5 + textWidth(w, 13) <= 400, w);
});

test('made-up labels at the end of the lines: the right margin holds the widest line of them at every width, and is unchanged for the dollar labels', () => {
  for (const width of WIDTHS) {
    const plain = gapLayout(width, 900), dollars = gapLayout(width, 900, [['Out $7.40T', 15], ['In $5.40T', 15]]);
    // The dollar labels fit the margin the chart always had.
    assert.deepEqual(dollars, plain, `${width}`);
    for (const labels of [[['Out 22.9%', 15], ['of GDP', 13]], [['Out $21,639', 15], ['per person', 13]], [['Out $7.40T', 15], ['in 2026 dollars', 13]], [['Out $123,456,789', 15]]]) {
      const { width: W, margin } = gapLayout(width, 900, labels);
      // A label starts 12 pixels right of the last point, which is on the plot's right edge, and must end inside the chart.
      for (const [words, size] of labels) assert.ok(W - margin.r + 12 + textWidth(words, size) <= W, `${width}: “${words}” runs off a margin of ${margin.r}`);
      assert.ok(margin.r >= plain.margin.r, `${width}: the margin shrank`);
    }
  }
  assert.equal(textWidth('of GDP', 13), 6 * 0.63 * 13);
});

test('made-up spread: two labels closer than the gap move apart by the same amount, each on its own side, so each stays nearer its own point', () => {
  assert.deepEqual(spread(100, 200, 34), [100, 200]);
  assert.deepEqual(spread(100, 120, 34), [93, 127]);
  assert.deepEqual(spread(120, 100, 34), [127, 93]);
  assert.deepEqual(spread(50, 50, 34), [33, 67]);
  for (let a = 0; a <= 60; a += 0.5) for (const b of [a - 20, a - 3, a + 3, a + 20]) {
    const [x, y] = spread(a, b, 34);
    assert.ok(Math.abs(y - x) >= 34 - 1e-9, `${a} and ${b} are still ${Math.abs(y - x)} apart`);
    assert.ok(Math.abs(x - a) <= Math.abs(x - b) + 1e-9 && Math.abs(y - b) <= Math.abs(y - a) + 1e-9, `${a} and ${b}: a label moved nearer the other point`);
  }
});

// ---- The amounts up the side of the chart of the gap, its widest gap, and the lines under the headline numbers ----

const saved = (key) => (index.files?.[key] && existsSync(new URL(`data/export/${index.files[key]}`, root)) ? JSON.parse(readFileSync(new URL(`data/export/${index.files[key]}`, root), 'utf8')) : null);
const P = saved('perspective'), H = saved('history'), PR = saved('projections');

test('made-up round steps and amounts up the side: 1, 2 or 5 times a power of ten; every multiple between the ends, zero among them; a larger step where the amounts would touch', () => {
  assert.deepEqual([niceStep(12e12), niceStep(0.45), niceStep(21000), niceStep(7), niceStep(0)], [5e12, 0.2, 10000, 2, 1]);
  for (const height of [120, 300, 520]) {
    const f = frame({ width: 400, height, margin: { l: 40, r: 10, t: 20, b: 30 }, x: [0, 1], y: [0, 12.3e12] });
    const t = yTicks(f, 0, 12.3e12);
    assert.equal(t[0].value, 0, `${height}`);
    assert.ok(t.every((x) => x.value <= 12.3e12 && x.y >= f.top && x.y <= f.bottom), `${height}: an amount outside the plot`);
    t.slice(1).forEach((x, i) => assert.ok(t[i].y - x.y >= 18 - 1e-9, `${height}: ${t[i].value} and ${x.value} are ${t[i].y - x.y} pixels apart`));
    assert.equal(new Set(t.slice(1).map((x, i) => Number((x.value - t[i].value).toPrecision(6)))).size, 1, `${height}: not evenly spaced`);
  }
  // Asked for ten steps on a short plot, the amounts would touch: the step grows until they do not.
  const short = frame({ width: 400, height: 90, margin: { l: 40, r: 10, t: 20, b: 10 }, x: [0, 1], y: [0, 12.3e12] }), few = yTicks(short, 0, 12.3e12, { count: 10 });
  few.slice(1).forEach((x, i) => assert.ok(few[i].y - x.y >= 18 - 1e-9, `${few[i].value} and ${x.value} are ${few[i].y - x.y} pixels apart`));
  assert.ok(few.length >= 2);
  // Below zero too: zero among them, and decimals that print as they should.
  const f = frame({ width: 300, height: 300, margin: { l: 40, r: 10, t: 10, b: 10 }, x: [0, 1], y: [-0.13, 0.46] });
  const t = yTicks(f, -0.13, 0.46);
  assert.ok(t.some((x) => x.value === 0) && t.every((x) => String(x.value).length < 8), JSON.stringify(t.map((x) => x.value)));
  assert.deepEqual([gapAxisWords(0, 'dollars'), gapAxisWords(4e12, 'dollars'), gapAxisWords(5e11, 'real'), gapAxisWords(0.2, 'share'), gapAxisWords(0.05, 'share'), gapAxisWords(20000, 'per_person'), gapAxisWords(2500, 'per_person'), gapAxisWords(0, 'per_person')], ['$0', '$4T', '$500B', '20%', '5%', '$20K', '$2.5K', '$0']);
});

test('the real chart of the gap, in every way of showing amounts and both ranges, at 340, 390, 760, 1280 and 1440 pixels: the amounts up the side start at zero, stay inside the plot and the chart, and never touch', () => {
  const year = JSON.parse(readFileSync(new URL(`data/export/fiscal-years/${index.default_fiscal_year}.json`, root), 'utf8'));
  const on = P ? modesOn(P, [...new Set([...(H?.years ?? []).map((y) => y.fiscal_year), ...index.fiscal_years.map((y) => y.fiscal_year)])]) : { dollars: true };
  const problems = [];
  for (const range of hasHistory(H) ? ['2015', '1940'] : ['2015']) for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => on[m])) {
    const T = historyModel(index, H, year, mode, mode === 'dollars' ? null : P, range, PR);
    const years = T.rows.map((r) => r.fiscal_year), high = Math.max(...T.points.flatMap((p) => [p.outlays, p.receipts]).filter((v) => typeof v === 'number'), 0) * 1.08;
    for (const width of [...WIDTHS, 1440]) {
      // As index.html lays it out: the amounts measured once, the left margin made to hold the widest, then measured again.
      const plain = gapLayout(width, 900), side = Math.max(...yTicks(frame({ ...plain, x: [years[0], years.at(-1)], y: [0, high] }), 0, high).map((t) => textWidth(gapAxisWords(t.value, mode), LABEL_SIZE)));
      const lay = gapLayout(width, 900, [], 0, side), f = frame({ ...lay, x: [years[0], years.at(-1)], y: [0, high] }), t = yTicks(f, 0, high), where = `since ${range} ${mode} at ${width}`;
      if (t[0].value !== 0 || Math.abs(t[0].y - f.bottom) > 1e-6) problems.push(`${where}: the amounts do not start at zero`);
      for (const [i, x] of t.entries()) {
        if (x.y < f.top - 1e-6 || x.y > f.bottom + 1e-6) problems.push(`${where}: ${gapAxisWords(x.value, mode)} is outside the plot`);
        if (f.left - 6 - textWidth(gapAxisWords(x.value, mode), LABEL_SIZE) < 0) problems.push(`${where}: ${gapAxisWords(x.value, mode)} runs off the chart`);
        if (i && t[i - 1].y - x.y < LABEL_SIZE * 1.2) problems.push(`${where}: ${gapAxisWords(t[i - 1].value, mode)} and ${gapAxisWords(x.value, mode)} touch`);
      }
      if (new Set(t.map((x) => gapAxisWords(x.value, mode))).size !== t.length) problems.push(`${where}: two amounts print alike: ${t.map((x) => gapAxisWords(x.value, mode))}`);
    }
  }
  assert.deepEqual(problems.slice(0, 8), []);
});

test('made-up labels placed: inside their box, clear of what must stay clear and of one another where any spot is, the first clear spot taken, and the first inside where none is clear', () => {
  const bounds = { left: 0, right: 200, top: 0, bottom: 100 };
  const line = lines([{ x: 0, y: 50 }, { x: 200, y: 50 }]);
  // Above the line it is clear; on it, it is not; a label wider than the room left at the right moves left to stay in.
  const [a, b] = placeLabels([{ width: 60, height: 13, spots: [{ x: 100, y: 55, anchor: 'middle' }, { x: 100, y: 40, anchor: 'middle' }] }, { width: 80, height: 13, spots: [{ x: 190, y: 40, anchor: 'start' }, { x: 190, y: 80, anchor: 'start' }] }], bounds, line);
  assert.deepEqual([a.x, a.y], [70, 40]);
  assert.deepEqual([b.x, b.y], [120, 80], 'the second label sat on the first or ran off the right');
  for (const p of [a, b]) assert.ok(p.box.left >= 0 && p.box.right <= 200 && p.box.top >= 0 && p.box.bottom <= 100);
  // Nowhere clear: the first spot inside the box; nothing inside: the first.
  assert.equal(placeLabels([{ width: 50, height: 13, spots: [{ x: 10, y: 5, anchor: 'start' }, { x: 10, y: 55, anchor: 'start' }] }], bounds, line)[0].y, 55);
  assert.equal(placeLabels([{ width: 50, height: 13, spots: [{ x: 10, y: 5, anchor: 'start' }] }], bounds, [])[0].y, 5);
  // A line's places: small boxes along it, every few pixels, none for a gap.
  const along = lines([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 60, y: null }, { x: 90, y: 0 }]);
  assert.ok(along.length >= 10 && along.every((p) => p.right <= 34));
});

test('made-up sparkline: zero at its bottom where every value is above zero, each value at its place left to right, a null a gap in the line, and below zero the line crosses its zero', () => {
  const c = spark([1, 2, null, 4, 3]);
  assert.deepEqual([c.width, c.height, c.zero], [120, 28, 25]);
  assert.deepEqual(c.points.map((p) => p.y === null ? null : Number(p.y.toFixed(3))), [19.5, 14, null, 3, 8.5]);
  assert.deepEqual(c.points.map((p) => p.x), [3, 31.5, 60, 88.5, 117]);
  assert.deepEqual(c.runs.map((r) => r.points.map((p) => p.i)), [[0, 1], [3, 4]]);
  const below = spark([-1, 3]);
  assert.ok(below.zero > below.points[1].y && below.zero < below.points[0].y && below.points[0].y <= 25 + 1e-9);
  assert.deepEqual(spark([null, null]).runs, []);
});

test('the real lines under the headline numbers: one point for each finished year of the index, oldest first, never the year in progress; in dollars the index\'s own figures, converted as each number is', () => {
  const done = index.fiscal_years.filter((y) => y.complete);
  for (const key of ['receipts', 'borrowed', 'debt']) {
    const series = sparkOf(index, key, 'dollars', null);
    assert.deepEqual(series.map((p) => p.fiscal_year), done.map((y) => y.fiscal_year), key);
    assert.deepEqual(series.map((p) => p.value), done.map((y) => ({ receipts: y.receipts, borrowed: -y.balance, debt: y.debt })[key]), key);
    if (!P) continue;
    for (const mode of ['share', 'real', 'per_person']) sparkOf(index, key, mode, P).forEach((p, i) => {
      const y = done[i], c = convert(series[i].value, y.fiscal_year, mode, P, key === 'debt' ? { stock: true, month: y.debt_date.slice(0, 7) } : {});
      assert.equal(p.value, c.reason ? null : c.value, `${key} ${mode} ${y.fiscal_year}`);
    });
  }
});

test('made-up log frame (Charts\' log scale, spec §4.3 of the navigation spec): the ends of its range are the plot\'s edges, each power of ten the same height, equal ratios equal steps; its range runs out to the 1, 2 or 5 times a power of ten around the values; its amounts are those marks, no two closer than 18 pixels, the 1s kept first; frame and a linear stack unchanged', () => {
  const m = { l: 40, r: 10, t: 10, b: 20 }, f = logFrame({ width: 500, height: 330, margin: m, x: [0, 10], y: [10, 1e5] });
  assert.deepEqual([f.log, f.y(10), f.y(1e5), f.left, f.right, f.x(5)], [true, 310, 10, 40, 490, 265]);
  for (const k of [1, 2, 3]) assert.ok(Math.abs((f.y(10 ** k) - f.y(10 ** (k + 1))) - 75) < 1e-9, `the decade from 10^${k}`);
  assert.ok(Math.abs((f.y(20) - f.y(40)) - (f.y(400) - f.y(800))) < 1e-9);
  assert.deepEqual([logRange([3.1e12, 4.8e12]), logRange([45e9, 52e12]), logRange([1e3, 1e3]), logRange([0.03, 0.07]), logRange([99, 101])], [[2e12, 5e12], [2e10, 1e14], [500, 2000], [0.02, 0.1], [50, 200]]);
  // Tall: every mark; short, the 1s first, then the 2s and the 5s where they fit.
  assert.deepEqual(logTicks(f, 10, 1e5).map((t) => t.value), [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5]);
  const short = logFrame({ width: 500, height: 120, margin: { l: 40, r: 10, t: 0, b: 0 }, x: [0, 10], y: [1, 1e8] });
  const sv = logTicks(short, 1, 1e8);
  assert.ok(sv.every((t) => [1, 2, 5].includes(Math.round(t.value / 10 ** Math.floor(Math.log10(t.value) + 1e-9)))));
  sv.slice(1).forEach((t, i) => assert.ok(Math.abs(t.y - sv[i].y) >= 18, `${sv[i].value} and ${t.value}`));
  assert.ok(sv.filter((t) => Number.isInteger(Math.log10(t.value))).length >= 4 && sv.every((t) => Number.isInteger(Math.log10(t.value))), `${sv.map((t) => t.value)}: a 2 or 5 kept before the 1s fit`);
  // frame is as it was; a stack with no log panel is the same as before.
  const lin = timeFrame({ width: 500, margin: { l: 40, r: 60 }, tops: [40, 24], height: 120, gap: 18, x: [0, 100], ys: [[0, 10], [-5, 5]] });
  assert.deepEqual(lin.map((x, i) => [x.top, x.bottom, x.y(i ? 0 : 5), x.log ?? false]), [[40, 160, 100, false], [202, 322, 262, false]]);
  const mixed = timeFrame({ width: 500, margin: { l: 40, r: 60 }, tops: [40, 24], height: 120, gap: 18, x: [0, 100], ys: [[1, 100], [-5, 5]], logs: [true, false] });
  assert.deepEqual(mixed.map((x) => [x.top, x.bottom, x.y(x.log ? 10 : 0), x.log ?? false]), [[40, 160, 100, true], [202, 322, 262, false]]);
});
