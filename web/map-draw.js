// A flat map shaded by a value, light to dark: the United States by state, or one state by county.
// This file draws the map from outlines it is handed. It loads nothing, so test/site-page.test.mjs
// can run it; web/map.js loads the outlines and calls it. Everything that decides the picture is
// here: which outline a row matches, the colour and label of each area, the square for an area too
// small to see, and where the colour scale stops.

import { placeKey, scaleTop, outlinesToUse } from './state-views.js';

const NS = 'http://www.w3.org/2000/svg';
const RAMP = {
  dark: ['#17335c', '#2f6fd6', '#7cc4ff'],
  light: ['#cfe1fb', '#5b9bf0', '#1552b8'],
};
// The smallest area a finger can hit reliably, in CSS pixels across.
const TOUCH = 44;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function ramp(theme, t) {
  const [a, b, c] = RAMP[theme].map(rgb);
  const [from, to, u] = t < 0.5 ? [a, b, t * 2] : [b, c, (t - 0.5) * 2];
  return `rgb(${from.map((v, i) => Math.round(v + (to[i] - v) * u)).join(',')})`;
}
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

/**
 * @param stage     element that will hold the map
 * @param outlines  { features, added }: the outlines of the layer as GeoJSON features, already projected
 *                  to 975 x 610, each with an `id` (a FIPS code) and `properties.name`; and for counties
 *                  the groups of added outlines (web/county-outlines-2023.json)
 * @param layer     'states' (the whole country) or 'counties' (the counties whose FIPS code starts with `prefix`)
 * @param rows      for counties: the year's rows, which decide whether an added group of outlines is drawn
 *                  in place of the ones it replaces (see outlinesToUse)
 * @param labels    how many of the largest areas carry a label
 * @param onPick    (area) => void, called when an area is clicked
 * @param tip, hideTip  tooltip functions shared with the rest of the page
 * @param format    (value, mode) => string
 *
 * update(rows, mode, theme): rows are matched by `key` (a FIPS code) or, for states, by `name`.
 * It returns { capped, below }: `capped` is { at, above } when the colours stop below the largest
 * value (see scaleTop), and `below` is how many areas are below zero and hatched.
 */
export function drawMap(stage, { features: atlas, added = [] }, { layer = 'states', prefix = '', rows = [], labels: labelCount = 6, onPick, tip, hideTip, format }) {
  let features = atlas;
  if (layer === 'counties') {
    const use = outlinesToUse(added, rows);
    const replaced = new Set(use.flatMap((g) => g.replaces));
    features = [...features.filter((f) => !replaced.has(String(f.id))), ...use.flatMap((g) => g.features)];
  }
  features = features.filter((f) => String(f.id).startsWith(prefix));
  const svg = el('svg', { role: 'group', 'aria-label': 'Map shaded by federal money' });
  // An amount below zero has no place on the colour scale. Its area is hatched instead.
  const hatch = `below-${layer}`;
  const pattern = svg.appendChild(el('defs')).appendChild(el('pattern', { id: hatch, patternUnits: 'userSpaceOnUse', width: 6, height: 6 }));
  pattern.appendChild(el('rect', { width: 6, height: 6, style: 'fill:var(--line)' }));
  pattern.appendChild(el('rect', { width: 2.4, height: 6, style: 'fill:var(--muted)' }));
  const hits = svg.appendChild(el('g')); // under the outlines, so an outline always takes its own pointer and click
  const shapes = svg.appendChild(el('g'));
  const callouts = svg.appendChild(el('g'));
  const labels = svg.appendChild(el('g', { class: 'map-labels' }));
  const areas = new Map(); // key -> { name, shapes, center, callout, square, hit, datum }
  let mode = 'total';
  const all = [Infinity, -Infinity, Infinity, -Infinity];

  for (const f of features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const d = polys.map((rings) => rings.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`).join('')).join('');
    // Label at the middle of the area's largest piece.
    const box = (ring) => { const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; };
    const boxes = polys.map((rings) => box(rings[0]));
    for (const b of boxes) { all[0] = Math.min(all[0], b[0]); all[1] = Math.max(all[1], b[1]); all[2] = Math.min(all[2], b[2]); all[3] = Math.max(all[3], b[3]); }
    const [x0, x1, y0, y1] = boxes.sort((a, b) => (b[1] - b[0]) * (b[3] - b[2]) - (a[1] - a[0]) * (a[3] - a[2]))[0];
    const path = shapes.appendChild(el('path', { d, class: 'state', tabindex: 0, role: 'button', 'vector-effect': 'non-scaling-stroke' }));
    const a = { id: String(f.id), name: f.properties.name, shapes: [path], center: [(x0 + x1) / 2, (y0 + y1) / 2], callout: null, square: null, hit: null, datum: null };
    // An area too small to see or click on the national map (the District of Columbia) also gets a
    // square beside it, joined to it by a line. The square is the area: same colour, same click.
    if (layer === 'states' && Math.max(x1 - x0, y1 - y0) < 8) {
      const size = 13, sx = x1 + 52, sy = a.center[1] - size / 2 + 4;
      callouts.appendChild(el('line', { x1: x1 + 1, y1: a.center[1], x2: sx - 1, y2: sy + size / 2, class: 'map-lead' }));
      a.shapes.push(callouts.appendChild(el('rect', { x: sx, y: sy, width: size, height: size, rx: 3, class: 'state', tabindex: 0, role: 'button' })));
      path.setAttribute('tabindex', -1);
      a.callout = [sx + size + 5, sy + size / 2];
      // On a phone the square is a few pixels across. An area around it that cannot be seen takes the
      // same pointer and click; update() sizes it, because its size depends on how wide the map is drawn.
      a.square = { x: sx, y: sy, size };
      a.hit = hits.appendChild(el('rect', { class: 'map-hit', fill: 'transparent', style: 'cursor:pointer', 'aria-hidden': 'true' }));
    }
    areas.set(layer === 'states' ? placeKey(a.name) : a.id, a);
    for (const shape of a.hit ? [...a.shapes, a.hit] : a.shapes) {
      shape.addEventListener('pointermove', (e) => (a.datum ? tip(e, a.datum.name ?? a.name, format(a.datum.value, mode)) : hideTip()));
      shape.addEventListener('pointerleave', hideTip);
      shape.addEventListener('click', () => a.datum && onPick(a.datum));
      shape.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && a.datum) { e.preventDefault(); onPick(a.datum); } });
    }
  }
  // The whole country uses the atlas frame; a single state is framed by its own outline.
  const pad = (all[1] - all[0]) * 0.03;
  const frame = layer === 'states' ? [0, 0, 975, 610] : [all[0] - pad, all[2] - pad, all[1] - all[0] + 2 * pad, all[3] - all[2] + 2 * pad];
  svg.setAttribute('viewBox', frame.join(' '));
  const unit = Math.max(frame[2] / 975, frame[3] / 610); // text is sized as it would be on the national map
  pattern.setAttribute('patternTransform', `rotate(45) scale(${unit})`);
  stage.replaceChildren(svg);

  function update(rows, nextMode, theme) {
    mode = nextMode;
    const key = mode === 'total' ? 'amount' : 'per_person';
    const byKey = new Map(rows.map((r) => [r.key ?? placeKey(r.name), r]));
    // An area has data when its row gives a number for this measure: zero and below zero are data too.
    const ranked = [...areas].map(([k, a]) => ({ a, d: byKey.get(k) })).filter((x) => typeof x.d?.[key] === 'number').sort((x, y) => y.d[key] - x.d[key]);
    const rank = new Map(ranked.map((x, i) => [x.a, i + 1]));
    const above = ranked.filter((x) => x.d[key] > 0);
    const max = above[0]?.d[key] ?? 1, top = above.length ? scaleTop(above.map((x) => x.d[key])) : 1;
    for (const [k, a] of areas) {
      const d = byKey.get(k), v = d?.[key], has = typeof v === 'number';
      a.datum = has ? { ...d, value: v, rank: rank.get(a), of: ranked.length } : null;
      // Square-root scale, so the many mid-sized areas do not all look the same next to the largest.
      const fill = !has ? 'var(--line)' : v < 0 ? `url(#${hatch})` : ramp(theme, Math.sqrt(Math.min(1, v / top)));
      for (const shape of a.shapes) {
        shape.style.fill = fill;
        shape.setAttribute('aria-label', has ? `${d.name ?? a.name}: ${format(v, mode)}` : `${a.name}: no data`);
      }
    }
    // The area around a square is TOUCH pixels across on the screen, however wide the map is drawn,
    // and never smaller than the square. (Before the map is laid out its width is not known: one unit is then one pixel.)
    // The map is measured only here, after every area has its colour. Measuring makes the browser settle the
    // shapes as they are at that moment: a new map measured before it is coloured is settled as black, and its
    // colours then fade in over the time the stylesheet gives a change of colour.
    const pixels = svg.getBoundingClientRect().width / frame[2] || 1;
    for (const a of areas.values()) {
      if (!a.hit) continue;
      const side = Math.max(a.square.size, TOUCH / pixels), away = (side - a.square.size) / 2;
      for (const [name, value] of Object.entries({ x: a.square.x - away, y: a.square.y - away, width: side, height: side })) a.hit.setAttribute(name, value);
    }
    labels.replaceChildren();
    const text = (g, cls, y, anchor, content) => { g.appendChild(el('text', { class: cls, y, 'text-anchor': anchor })).textContent = content; };
    // Labels go on in rank order; one that would sit on top of a larger area's label is left off.
    const placed = [], valued = new Set();
    for (const { a, d } of ranked.slice(0, labelCount * 2)) {
      if (placed.length >= labelCount) break;
      const at = a.callout ?? a.center;
      if (placed.some(([x, y]) => Math.abs(x - at[0]) < 84 * unit && Math.abs(y - at[1]) < 30 * unit)) continue;
      placed.push(at);
      valued.add(a);
      if (a.callout) continue; // labelled beside its square, below
      const g = labels.appendChild(el('g', { transform: `translate(${at[0]},${at[1]}) scale(${unit})` }));
      text(g, 'map-name', -3, 'middle', d.name ?? a.name);
      text(g, 'map-value', 13, 'middle', format(d[key], mode));
    }
    // An area drawn as a square always carries its short name, and its value when it ranks among those labelled.
    for (const a of areas.values()) {
      if (!a.callout || !a.datum) continue;
      const g = labels.appendChild(el('g', { transform: `translate(${a.callout[0]},${a.callout[1]}) scale(${unit})` }));
      text(g, 'map-name', 4, 'start', a.datum.code ?? a.name);
      if (valued.has(a)) text(g, 'map-value', 19, 'start', format(a.datum.value, mode));
    }
    return { capped: top < max ? { at: top, above: above.filter((x) => x.d[key] > top).map((x) => x.d.name ?? x.a.name) } : null, below: ranked.filter((x) => x.d[key] < 0).length };
  }

  return { update, has: (key) => areas.has(layer === 'states' ? placeKey(key) : key), idOf: (name) => areas.get(placeKey(name))?.id };
}
