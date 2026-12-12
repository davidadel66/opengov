// The site's number formatting (web/lib.js, and of100 and bars in web/views.js).
// Every figure on the page goes through these few functions, so they are checked around every
// boundary where an amount changes its unit or its number of digits, above and below zero.
import test from 'node:test';
import assert from 'node:assert/strict';
import { money, dollars, part, versus, day, month, gdpShare, gdpShareExact, perHead } from '../web/lib.js';
import { of100, bars } from '../web/views.js';

// ---- money() ----------------------------------------------------------------------------------

/**
 * What an amount of whole cents must print as, worked out with whole numbers only, apart from money():
 * cents under a dollar, whole dollars under a million, then three significant figures and M, B or T.
 * Halves round up. Past 999 trillion there is no larger unit, so whole trillions.
 */
function expected(cents) {
  if (cents === 0n) return '$0';
  if (cents < 100n) return `$0.${String(cents).padStart(2, '0')}`;
  const dollars = (cents + 50n) / 100n;
  const commas = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  if (dollars < 1_000_000n) return `$${commas(dollars)}`;
  // Three significant figures of the amount itself, not of the rounded dollars.
  let digits = String(cents / 100n).length;
  const scale = 10n ** BigInt(digits - 3 + 2); // one unit of the third figure, in cents
  let three = (cents + scale / 2n) / scale;
  if (three === 1000n) { three = 100n; digits += 1; }
  if (digits > 15) return `$${commas((cents + 50_000_000_000_000n) / 100_000_000_000_000n)}T`;
  const lead = ((digits - 1) % 3) + 1; // figures before the decimal point
  const text = String(three);
  return `$${text.slice(0, lead)}${lead < 3 ? `.${text.slice(lead)}` : ''}${'MBT'[Math.floor((digits - 7) / 3)]}`;
}

/** The only shapes an amount may take, whatever its size. */
const SHAPES = [
  /^\$0$/, // nothing
  /^−?\$0\.(0[1-9]|[1-9]\d)$/, // cents, never $0.00
  /^−?\$[1-9]\d{0,2}(,\d{3})?$/, // whole dollars, up to $999,999
  /^−?\$([1-9]\.\d\d|[1-9]\d\.\d|[1-9]\d\d)[MBT]$/, // three figures and a unit
  /^−?\$[1-9]\d{0,2}(,\d{3})+T$/, // whole trillions past 999
];
/** Read a printed amount back as dollars, with the size of its last printed figure. */
function readBack(text) {
  const m = /^(−?)\$([\d,]+)(?:\.(\d+))?([MBT]?)$/.exec(text);
  const unit = { '': 1, M: 1e6, B: 1e9, T: 1e12 }[m[4]];
  return { value: (m[1] ? -1 : 1) * Number(`${m[2].replace(/,/g, '')}.${m[3] ?? '0'}`) * unit, step: unit / 10 ** (m[3]?.length ?? 0) };
}

// Every place the format changes, in cents: nothing to cents, cents to dollars, dollars to millions,
// and in each unit the three places where a figure moves across the decimal point or into the next unit.
const BOUNDARIES = [1n, 50n, 100n, 99_999_950n, 100_000_000n];
for (const unit of [10n ** 8n, 10n ** 11n, 10n ** 14n]) for (const at of [9995n, 10_000n, 99_950n, 100_000n, 999_500n, 1_000_000n]) BOUNDARIES.push((unit * at) / 1000n);

// A double holds whole cents exactly only up to about $90 trillion; beyond that the cases are whole dollars.
const EXACT_CENTS = 9_000_000_000_000_000n;
const usable = (cents) => cents < EXACT_CENTS || cents % 100n === 0n;
/** Amounts around every boundary: the 300 smallest steps either side of it (cents, or dollars for the largest), then wider steps out to a tenth of it. */
function* aroundBoundaries() {
  for (const b of BOUNDARIES) {
    const smallest = b < EXACT_CENTS ? 1n : 100n;
    for (let d = -300n; d <= 300n; d++) if (b + d * smallest >= 0n) yield b + d * smallest;
    for (let step = 1000n; step < b / 10n; step *= 10n) for (let k = -9n; k <= 9n; k++) if (k !== 0n) yield b + k * step;
  }
}
/** Every amount with one, two, three or four figures followed by zeros, from a cent to $9,999 trillion. */
function* acrossTheRange() {
  for (let scale = 1n; scale <= 10n ** 14n; scale *= 10n) for (let k = 1n; k <= 9999n; k += k < 1000n ? 1n : 7n) yield k * scale;
}
const toDollars = (cents) => Number(cents) / 100;

test('money(): around every boundary, the amount is rounded first and then given its unit', () => {
  let checked = 0;
  const wrong = [];
  for (const cents of aroundBoundaries()) {
    if (!usable(cents)) continue;
    checked++;
    const got = money(toDollars(cents)), want = expected(cents);
    if (got !== want && wrong.length < 12) wrong.push(`${toDollars(cents)} prints ${got}, should be ${want}`);
  }
  assert.ok(checked > 15000, `only ${checked} amounts were checked`);
  assert.deepEqual(wrong, []);
});

test('money(): across the whole range, from a cent to thousands of trillions', () => {
  let checked = 0;
  const wrong = [];
  for (const cents of acrossTheRange()) {
    if (!usable(cents)) continue;
    checked++;
    const got = money(toDollars(cents)), want = expected(cents);
    if (got !== want && wrong.length < 12) wrong.push(`${toDollars(cents)} prints ${got}, should be ${want}`);
  }
  assert.ok(checked > 20000, `only ${checked} amounts were checked`);
  assert.deepEqual(wrong, []);
});

test('money(): every amount has one of five shapes, reads back to within half its last figure, and never goes down as the amount goes up', () => {
  const all = [...aroundBoundaries(), ...acrossTheRange()].filter(usable).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const wrong = [];
  let before = -1;
  for (const cents of all) {
    const v = toDollars(cents), text = money(v);
    const say = (why) => wrong.length < 12 && wrong.push(`${v} prints ${text}: ${why}`);
    if (!SHAPES.some((re) => re.test(text))) { say('not a shape an amount may take'); continue; }
    const { value, step } = readBack(text);
    if (Math.abs(value - v) > step / 2 + v * 1e-12) say(`reads back as ${value}, more than half of ${step} away`);
    if (value < before) say(`a larger amount prints as less than a smaller one (${before})`);
    if (cents > 0n && value === 0) say('an amount that is not zero prints as $0');
    before = value;
  }
  assert.deepEqual(wrong, []);
});

test('money(): an amount below zero prints like the same amount above zero with a minus sign, and zero has no sign', () => {
  const wrong = [];
  for (const cents of [...aroundBoundaries(), ...acrossTheRange()].filter(usable)) {
    const v = toDollars(cents), plus = money(v), minus = money(-v);
    if (minus !== (plus === '$0' ? '$0' : `−${plus}`) && wrong.length < 12) wrong.push(`${-v} prints ${minus}, ${v} prints ${plus}`);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([0, -0, 0.004, -0.004, null, undefined].map(money), ['$0', '$0', '$0', '$0', '—', '—']);
});

test('money(): the amounts the audit found printed wrongly', () => {
  // Each of these is a figure in the saved data. Before: $1000M, $1000M, $100.0B, $10.00B, $1,000,000, $100.0M, $0.
  assert.deepEqual([999742116.3, 999840049.96, 99954455188.26, 9998975715.09, 999999.96, 99995504, 0.03].map(money), ['$1.00B', '$1.00B', '$100B', '$10.0B', '$1.00M', '$100M', '$0.03']);
  assert.deepEqual([999.5e9, 999.4e9, 999.5e6, 999.4e6, -999.6e9, 9.995e12, 99.95e12, 999.5e12].map(money), ['$1.00T', '$999B', '$1.00B', '$999M', '−$1.00T', '$10.0T', '$100T', '$1,000T']);
  assert.deepEqual([0.01, 0.49, 0.994, 0.995, 1.49, 999999.49, 999999.5, 1e6, 40770711005867.6, -155018778526.26].map(money), ['$0.01', '$0.49', '$0.99', '$1', '$1', '$999,999', '$1.00M', '$1.00M', '$40.8T', '−$155B']);
});

test('dollars(): whole dollars in full, with a proper minus sign', () => {
  assert.deepEqual([12617.14, 0.4, -10138.89, -0.01, -0.5, 999999.5].map(dollars), ['$12,617', '$0', '−$10,139', '$0', '−$1', '$1,000,000']);
});

// ---- shares -----------------------------------------------------------------------------------

/** A printed share read back: the number, and how far the true share may be from it. */
function readShare(text, pattern) {
  const m = pattern.exec(text);
  if (!m) return null;
  return { value: Number(m[1]), slack: m[1].includes('.') ? 0.5 / 10 ** m[1].split('.')[1].length : 0.5 };
}

test('part(): a percentage never rounds up to 100% or down to 0%, never gains a digit, and is true to the figures printed', () => {
  const wrong = [];
  let before = 0;
  for (let i = 1; i <= 1_000_000; i += i < 20_000 || i > 980_000 ? 1 : 13) {
    const x = i / 1_000_000, text = part(x);
    const say = (why) => wrong.length < 12 && wrong.push(`${x} prints ${text}: ${why}`);
    if (text === 'under 0.1%') { if (!(x < 0.001)) say('is not under 0.1%'); continue; }
    if (text === 'over 99.9%') { if (!(x > 0.999 && x < 1)) say('is not between 99.9% and all of it'); continue; }
    const r = readShare(text, /^(\d{1,2}(?:\.\d)?|100)%$/);
    if (!r) { say('not a shape a share may take'); continue; }
    if (r.value === 100 && x < 1) say('rounds up to 100% although it is not all of it');
    if (r.value === 0) say('rounds down to nothing');
    if (/^\d\d\.\d%$/.test(text) && r.value < 99.5) say('has a decimal although it is 10% or more');
    if (Math.abs(x * 100 - r.value) > r.slack + 1e-9) say(`is ${x * 100}%`);
    if (r.value < before) say('a larger share prints as less than a smaller one');
    before = r.value;
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([0.0004, 0.00096, 0.001, 0.0994, 0.0996, 0.1, 0.5, 0.9949, 0.995, 0.999, 0.9991, 0.99999, 1].map(part), ['under 0.1%', 'under 0.1%', '0.1%', '9.9%', '10%', '10%', '50%', '99%', '99.5%', '99.9%', 'over 99.9%', 'over 99.9%', '100%']);
});

test('of100(): dollars of every $100 never round up to $100 or down to $0, and are true to the figures printed', () => {
  const wrong = [];
  let before = 0;
  for (let i = 1; i <= 2_000_000; i += i < 30_000 || i > 1_980_000 ? 1 : 17) {
    const x = i / 2_000_000, text = of100(x);
    const say = (why) => wrong.length < 12 && wrong.push(`${x} prints ${text}: ${why}`);
    if (text === 'under $0.01 of every $100') { if (!(x * 100 < 0.01)) say('is not under a cent'); continue; }
    if (text === 'over $99.9 of every $100') { if (!(x * 100 > 99.9 && x < 1)) say('is not between $99.9 and all of it'); continue; }
    const r = readShare(text, /^\$(\d{1,3}(?:\.\d\d?)?) of every \$100$/);
    if (!r) { say('not a shape a share may take'); continue; }
    if (r.value === 100 && x < 1) say('rounds up to $100 although it is not all of it');
    if (r.value === 0) say('rounds down to nothing');
    if (/^\$(10\.0|1\.00|100\.0) /.test(text)) say('gains a digit at a boundary');
    if (Math.abs(x * 100 - r.value) > r.slack + 1e-9) say(`is $${x * 100} of every $100`);
    if (r.value < before) say('a larger share prints as less than a smaller one');
    before = r.value;
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([0.00004, 0.00005, 0.00994, 0.00996, 0.0994, 0.0996, 0.27, 0.994, 0.997, 0.9995, 1].map(of100).map((t) => t.replace(' of every $100', '')), ['under $0.01', '$0.01', '$0.99', '$1', '$9.9', '$10', '$27', '$99', '$99.7', 'over $99.9', '$100']);
});

test('gdpShare(): a share of GDP has one decimal from 0.1% up, two significant figures below, never prints 0% for an amount that is not zero, and is true to the figures printed', () => {
  const wrong = [];
  let before = 0;
  for (let i = 1; i <= 3_000_000; i += i < 20_000 ? 1 : 97) {
    const x = i / 1_000_000, text = gdpShare(x);
    const say = (why) => wrong.length < 12 && wrong.push(`${x} prints ${text}: ${why}`);
    if (text === 'under 0.001%') { if (!(x * 100 < 0.001)) say('is not under 0.001%'); continue; }
    const r = readShare(text, /^(\d+(?:\.\d+)?)%$/);
    if (!r) { say('not a shape a share may take'); continue; }
    if (r.value === 0) say('rounds down to nothing');
    if (r.value >= 0.1 && !/^\d+\.\d%$/.test(text)) say('has more or fewer than one decimal from 0.1% up');
    if (r.value < 0.1 && Number(r.value.toPrecision(2)) !== r.value) say('has more than two significant figures below 0.1%');
    if (Math.abs(x * 100 - r.value) > r.slack + 1e-9) say(`is ${x * 100}%`);
    if (r.value < before) say('a larger share prints as less than a smaller one');
    before = r.value;
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([0, 1e-6, 1e-5, 0.000034, 0.00096, 0.001, 0.058249, 0.17175, 1.2349, -0.0001].map(gdpShare), ['0%', 'under 0.001%', '0.001%', '0.0034%', '0.1%', '0.1%', '5.8%', '17.2%', '123.5%', '−0.01%']);
  assert.deepEqual([0.0582490, 0.00001234567, 0].map(gdpShareExact), ['5.825%', '0.001235%', '0.000%']);
});

test('perHead(): an amount for each person is whole dollars from $100 up, cents below, and never $0 for an amount that is not zero', () => {
  assert.deepEqual([15315.53, 99.5, 99.49, 12.3, 0.005, 0.004, 0, -5194.37, -0.5].map(perHead), ['$15,316', '$100', '$99.49', '$12.30', '$0.01', 'under $0.01', '$0', '−$5,194', '−$0.50']);
  for (let c = 1; c <= 20000; c += 7) {
    const v = c / 100, text = perHead(v), n = Number(text.replace(/[$,]/g, ''));
    assert.ok(Math.abs(n - v) <= (v >= 99.5 ? 0.5 : 0.005) + 1e-9, `${v} prints ${text}`);
  }
});

// ---- "vs last year" ---------------------------------------------------------------------------

test('versus(): a percentage only against an amount above zero, and never one that means nothing', () => {
  // The two examples in the audit: a prior year below zero, and one close to zero.
  assert.equal(versus(275021199661.93, -2649105.58), '▲ $275B vs last year'); // was "▲ 10381762.5%"
  assert.equal(versus(457527965.21, -432216232.05), '▲ $890M vs last year'); // was "▲ 205.9%"
  assert.equal(versus(176809441.4, 4506312.19), '▲ $172M vs last year'); // 3,824% of a small amount
  // Ordinary changes keep their percentage.
  assert.equal(versus(1992473224352.42, 1775369189818.35), '▲ 12.2% vs last year');
  assert.equal(versus(1375388552955, 2775574881310.02), '▼ 50.4% vs last year');
  assert.equal(versus(1090, 100), '▲ 990.0% vs last year');
  assert.equal(versus(1100, 100), '▲ $1,000 vs last year'); // 1,000% and up is given in dollars
  // Below zero now, or below zero in both years: dollars, with the direction of the printed amount.
  assert.equal(versus(-50, 100), '▼ $150 vs last year');
  assert.equal(versus(-155e9, -140e9), '▼ $15.0B vs last year');
  assert.equal(versus(-100e6, -140e6), '▲ $40.0M vs last year');
  assert.equal(versus(5, 0), '▲ $5 vs last year');
  // Nothing to compare with, no change, and changes too small or too close to all of it to round.
  assert.equal(versus(100, null), null);
  assert.equal(versus(100, undefined), null);
  assert.equal(versus(465000000, 465000000), 'No change vs last year');
  assert.equal(versus(4258015000, 4257101000), '▲ under 0.1% vs last year'); // was "▲ 0.0%"
  assert.equal(versus(60084110625.52, 60086660736.79), '▼ under 0.1% vs last year');
  assert.equal(versus(0, 250), '▼ 100% vs last year');
  assert.equal(versus(0.2, 1000), '▼ over 99.9% vs last year');
  assert.equal(versus(368940118602.77, 404500000000, 'the same period last year'), '▼ 8.8% vs the same period last year');
});

test('versus(): over a sweep of amounts, a percentage appears only where it can be read', () => {
  const amounts = [-3e9, -2.5e6, -1, 0, 0.01, 1, 999, 2.6e6, 4.5e8, 9.99e9, 1e10, 2.75e11];
  for (const prior of amounts) for (const value of amounts) {
    const text = versus(value, prior);
    if (value === prior) { assert.equal(text, 'No change vs last year'); continue; }
    assert.match(text, value > prior ? /^▲ / : /^▼ /, `${value} against ${prior}: ${text}`);
    const percent = /^. (?:under |over )?([\d.]+)% /.exec(text);
    if (prior <= 0 || value < 0) assert.equal(percent, null, `${value} against ${prior} prints a percentage: ${text}`);
    if (percent) assert.ok(Number(percent[1]) < 1000 && Number(percent[1]) > 0, `${value} against ${prior}: ${text}`);
    if (!percent) assert.match(text, /^. \$[\d.,]+[MBT]? vs last year$/, `${value} against ${prior}: ${text}`);
  }
});

// ---- dates and lists --------------------------------------------------------------------------

test('dates are written out, without shifting by time zone', () => {
  assert.deepEqual([day('2026-11-25'), day('2026-10-01'), month('2026-10-31'), month('2027-01-31')], ['November 25, 2026', 'October 1, 2026', 'October 2026', 'January 2027']);
  assert.deepEqual([day('2026-11-25', true), month('2026-10-31', true), month('2027-05-31', true)], ['Nov 25, 2026', 'Oct 2026', 'May 2027']);
});

test('bars(): a long list is cut to seven with a last line for the rest, so it still adds up', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ label: `Line ${i + 1}`, value: 100 - i * 10 }));
  assert.equal(bars(null), null);
  assert.equal(bars([]), null);
  assert.deepEqual(bars(list(7)), { shown: list(7), more: null });
  assert.deepEqual(bars(list(8)), { shown: list(8), more: null }); // one more is simply shown
  const cut = bars(list(12)); // 100, 90 ... 40 are shown; 30, 20, 10, 0, −10 are not
  assert.equal(cut.shown.length, 7);
  assert.deepEqual(cut.more, { label: 'and 5 more, which add up to', value: 50 });
  assert.equal(cut.shown.reduce((t, x) => t + x.value, 0) + cut.more.value, list(12).reduce((t, x) => t + x.value, 0));
});

// ---- newest() -----------------------------------------------------------------------------------

test('newest(): a call that a later call has overtaken is told so, however late its data arrives', async () => {
  const { newest } = await import('../web/lib.js');
  const drawn = [];
  // Stands in for the page's render: wait for the year's data, then draw, unless a newer call has started.
  const render = newest(async (stale, year, wait) => { await new Promise((r) => setTimeout(r, wait)); if (stale()) return; drawn.push(year); });
  // Click 2019, whose data is slow, then 2021 before it has arrived.
  await Promise.all([render(2019, 40), render(2021, 5)]);
  assert.deepEqual(drawn, [2021]);
  // A call nothing has overtaken draws.
  await render(2019, 1);
  assert.deepEqual(drawn, [2021, 2019]);
  // Without the check the slow answer would land last: this is what the page did before.
  const old = [];
  const unguarded = async (year, wait) => { await new Promise((r) => setTimeout(r, wait)); old.push(year); };
  await Promise.all([unguarded(2019, 40), unguarded(2021, 5)]);
  assert.deepEqual(old, [2021, 2019]);
});
