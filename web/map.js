// Loads the outlines for a map, then draws it with web/map-draw.js.
// Outlines come from us-atlas (U.S. Census Bureau boundaries, already projected to 975 x 610).
// The few county-level areas that file does not have are saved beside this file, in
// county-outlines-2023.json, projected the same way, so nothing more is loaded from the network.
// Only the loading is here, because it needs the network. What the map shows is decided in
// map-draw.js, which loads nothing and is run by the tests.

import { feature } from 'https://cdn.jsdelivr.net/npm/topojson-client@3/+esm';
import { drawMap } from './map-draw.js';

const ATLAS = { states: 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-albers-10m.json', counties: 'https://cdn.jsdelivr.net/npm/us-atlas@3/counties-albers-10m.json' };
const ADDED = new URL('./county-outlines-2023.json', import.meta.url).href;
const loaded = new Map();
const getJson = (url) => { if (!loaded.has(url)) loaded.set(url, fetch(url).then((r) => r.json())); return loaded.get(url); };

/**
 * A map of `layer` ('states', or 'counties') in `stage`. The options, and what is returned, are drawMap's.
 * One more option, `stale`: a function that says whether the page has moved on while the outlines were
 * loading. If it has, nothing is put in `stage` and null is returned, so a map that arrives late cannot
 * replace what a newer render has drawn there.
 */
export async function createMap(stage, options = {}) {
  const layer = options.layer ?? 'states';
  const topo = await getJson(ATLAS[layer]);
  const features = feature(topo, topo.objects[layer]).features;
  const added = layer === 'counties' ? (await getJson(ADDED)).groups : [];
  if (options.stale?.()) return null;
  return drawMap(stage, { features, added }, options);
}
