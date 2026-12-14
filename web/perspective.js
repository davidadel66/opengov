// What "Show amounts as" does. An amount is published in dollars of its own year; the switch can also give it as a share
// of GDP, in dollars of one year (real terms), or for each person. Each converted amount is calculated here from
// perspective.json (data/export/), and says what it was converted with: the year's GDP and the quarters it is the mean of,
// the price index of the months it is the mean of, or the population and the day of it.
// Pure, like web/views.js: test/site-perspective.test.mjs runs it over every year and every way of showing amounts.

import { money, exact, gdpShare, gdpShareExact, perHead, people, day, month } from './lib.js';
import { link, saved, gapCaption, gapDebt, debtMoves, widestSince, tagOf } from './views.js';

export const MODES = ['dollars', 'share', 'real', 'per_person'];

/** One fiscal year of perspective.json, or null. */
export const yearOf = (P, fy) => P?.years?.find((y) => y.fiscal_year === fy) ?? null;
const baseOf = (P) => P?.base?.fiscal_year ?? null;

/**
 * Where the price index comes from, from perspective.json's sources.cpi: its publisher, the publisher's series, and who
 * republishes the copy OpenGov reads (`republished`: { name, series, url }), or null when OpenGov reads the publisher's
 * own. A file written before `publisher` and `republished_by` existed names FRED only by its source key ('fred_…').
 * Every word the site says about the price index is built from this, so none names a source the data did not come from.
 */
export function cpiSource(P) {
  const c = P?.sources?.cpi ?? {};
  const republished = c.republished_by !== undefined ? c.republished_by
    : /^fred_/.test(c.source ?? '') ? { name: 'FRED', series: c.source.slice(5), url: c.url ?? null } : null;
  return { publisher: c.publisher ?? 'U.S. Bureau of Labor Statistics', series: c.bls_series ?? 'CUUR0000SA0', republished, page: c.bls_page ?? null };
}
const the = (name) => (/^U\.S\. /.test(name) ? `the ${name}` : name);
/** "the U.S. Bureau of Labor Statistics' series CUUR0000SA0, not seasonally adjusted", and how OpenGov got it when it was republished. */
export function cpiWords(P) {
  const c = cpiSource(P);
  return `${the(c.publisher)}'${/s$/.test(c.publisher) ? '' : 's'} series ${c.series}, not seasonally adjusted${c.republished ? `, as ${c.republished.name} republishes it${c.republished.series ? ` (series ${c.republished.series})` : ''}` : ''}`;
}

/**
 * How each way of showing amounts works, in a sentence or two each, for the About tab: [{ mode, label, words }]. Only
 * Dollars without perspective.json, since nothing else can be shown then.
 */
export function methodWords(P) {
  const out = [{ mode: 'dollars', label: 'Dollars', words: 'Dollars of each year, as published: not adjusted for inflation.' }];
  if (!P) return out;
  const base = baseOf(P);
  out.push(
    // (Each sentence 25 words or fewer: the About tab shows these in view, S9.)
    { mode: 'share', label: '% of GDP', words: "The amount divided by the fiscal year's gross domestic product: the mean of the Bureau of Economic Analysis's four quarters. Before 1948, which BEA's quarters do not reach, it is OMB's figure in its Historical Tables, Table 10.1. A share is given only once BEA has published all four quarters of the year." },
    { mode: 'real', label: base ? `${base} dollars` : 'Dollars of one year', words: `An amount of money over a year times the CPI-U of fiscal year ${base ?? 'of the base'} over the CPI-U of its own year. A balance on a day, such as the debt, uses the CPI-U of its month in place of its year's. CPI-U is ${cpiWords(P)}. A year's CPI-U is the mean of its published months; the base year is the newest with a September statement and every month published.` },
    { mode: 'per_person', label: 'Per person', words: "The amount divided by the Census Bureau's estimate of the population on the July 1 inside the fiscal year. It is taken from the newest file that has it. While that July 1 is not published, the newest one stands in, and the pop-up says so." },
  );
  return out;
}

/**
 * The note behind the switch's ⓘ: what each way of showing amounts does, in a sentence each (the price index named by
 * where its numbers come from, web/perspective.js cpiSource), and what the switch converts on Overview.
 */
export function showNote(P) {
  const base = baseOf(P), c = cpiSource(P);
  return `Dollars are dollars of each year, not adjusted for inflation. % of GDP divides by the fiscal year's GDP: the mean of BEA's four quarters (OMB's Table 10.1 before 1948). ${base ? `${base} dollars converts` : 'Dollars of one year convert'} with CPI-U from ${the(c.publisher)}${c.republished ? `, as ${c.republished.name} republishes it` : ''}. Per person divides by the Census Bureau's estimate of the population on July 1. Each converted amount is calculated by OpenGov, and its pop-up shows how. Here it converts the headline numbers and the chart of the gap; the diagram stays in dollars.`;
}

/** The words on the switch's button for a way of showing amounts: [wide, under 760 pixels, what a screen reader is given]. The real-terms button names the year whose dollars it gives. */
export function modeLabel(mode, P) {
  const base = baseOf(P);
  return { dollars: ['Dollars', 'Dollars', 'Dollars of each year'], share: ['% of GDP', '% GDP', 'Percent of GDP'], real: [`${base} dollars`, `${base} $`, `${base} dollars`], per_person: ['Per person', 'Per person', 'Per person'] }[mode];
}

const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
/** The months a year of perspective.json covers, as 'YYYY-MM': from October before 1 October 1976's change of fiscal year, from July before it, as many as the year has (`months`). */
export function monthsOf(y) {
  const [y0, m0] = y.fiscal_year >= 1977 ? [y.fiscal_year - 1, 10] : [y.fiscal_year - 1, 7];
  return Array.from({ length: y.months }, (_, i) => { const k = m0 - 1 + i; return ym(y0 + Math.floor(k / 12), (k % 12) + 1); });
}
/** The price index for one month: { text } as published, { never: true } for a month BLS never published, or null while it is not published. */
function cpiAt(P, m) {
  for (const y of P.years) {
    if (y.cpi_debt_month?.[0] === m) return { text: y.cpi_debt_month[1] };
    const hit = y.cpi_months.find(([k]) => k === m);
    if (hit) return { text: hit[1] };
    if (y.cpi_never.includes(m)) return { never: true };
  }
  return null;
}
// Published index values have three decimals, so a sum of them is exact in thousandths.
const thousandths = (texts) => texts.reduce((t, x) => t + Math.round(Number(x) * 1000), 0);
const index3 = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const months = (list) => (list.length === 1 ? month(`${list[0]}-01`) : `${month(`${list[0]}-01`)} to ${month(`${list.at(-1)}-01`)}`);
const neverWords = (list) => list.map((m) => month(`${m}-01`)).join(' and ');

/** How a year's price index is made: the months it is the mean of, what they add up to, and any month BLS never published. */
function meanWords(y) {
  const got = y.cpi_months.map(([m]) => m), n = got.length;
  const span = y.months === 12 ? `fiscal year ${y.fiscal_year}` : `the ${y.months === 1 ? 'month' : `${y.months} months`} of fiscal year ${y.fiscal_year} the statement covers`;
  return `${index3(y.cpi)} is the mean over ${span}: ${n === 1 ? 'one month' : `${n} months`}, ${months(got)}${n > 1 ? `, adding up to ${index3(thousandths(y.cpi_months.map(([, t]) => t)) / 1000)}` : ''}${y.cpi_never.length ? `; BLS never published ${neverWords(y.cpi_never)}` : ''}`;
}
/** The real-terms base, in words: the year, and the months its price index is the mean of. */
export function baseWords(P) {
  const b = yearOf(P, baseOf(P));
  if (!b) return null;
  const got = b.cpi_months.map(([m]) => m);
  return `the average consumer prices of fiscal year ${b.fiscal_year} (CPI-U over ${got.length} months, ${months(got)}${b.cpi_never.length ? `; BLS never published ${neverWords(b.cpi_never)}` : ''})`;
}

// Why an amount is shown in dollars in a mode that would convert it. Each sentence ends "Shown in dollars."
const SHARE_WAIT = (fy, n) => `A share of GDP is given once BEA has published all four quarters of the fiscal year. For ${fy} it has published ${n} of 4. Shown in dollars.`;
const PRICE_WAIT = (m) => `The price index for ${month(`${m}-01`)} is not published yet. Shown in dollars.`;
const NONE = (fy, what) => `OpenGov has no ${what} for fiscal year ${fy}. Shown in dollars.`;

/** The July 1 a fiscal year's own population is for: in the year for October-to-September years, the year before for July-to-June years. */
const ownJuly = (fy) => (fy >= 1977 ? fy : fy - 1);
/** The population a year divides by, in words: the day, the estimate, and when it stands in for the year's own. */
export function populationWords(y) {
  return `the Census Bureau's estimate of the population of the United States on ${day(y.population_date)} (${y.population_basis})${y.population_substitute ? `, the newest it had published when OpenGov last downloaded its estimates, standing in for July 1, ${ownJuly(y.fiscal_year)}` : ''}`;
}

/**
 * An amount of fiscal year `fy` as `mode` shows it. A flow (money over the year) is converted with the year's own GDP,
 * price index or population; a stock (a balance on a day, `stock`) is converted in real terms with the price index of its
 * own month (`month`, 'YYYY-MM'). Returns { value, text, short, unit, made }: the converted amount, the words to print
 * ("5.8% of GDP", or "5.8%" and "of GDP" apart), and `made`, the source line of the conversion (words and links). Or
 * { reason } when it cannot be converted: the sentence that says why and that the amount is shown in dollars.
 */
export function convert(amount, fy, mode, P, { stock = false, month: on = null } = {}) {
  if (mode === 'dollars') return { value: amount, text: money(amount), short: money(amount), unit: null, made: null };
  const y = yearOf(P, fy);
  if (mode === 'share') {
    if (!y || (!y.gdp_complete && !y.gdp_quarters)) return { reason: NONE(fy, 'GDP') };
    if (!y.gdp_complete || !(y.gdp > 0)) return { reason: SHARE_WAIT(fy, y.gdp_quarters?.length ?? 0) };
    const value = amount / y.gdp;
    return { value, short: gdpShare(value), unit: 'of GDP', text: `${gdpShare(value)} of GDP`, made: shareMade(amount, value, y, P) };
  }
  if (mode === 'real') {
    const base = yearOf(P, baseOf(P));
    if (!y || !base || !(P.base.cpi > 0)) return { reason: NONE(fy, 'price index') };
    let index, shown, of, how;
    if (stock) {
      const at = on ? cpiAt(P, on) : null;
      if (!at) return { reason: PRICE_WAIT(on) };
      if (at.never) return { reason: `BLS never published the price index for ${month(`${on}-01`)}, the month of this figure. Shown in dollars.` };
      [index, shown, of] = [Number(at.text), at.text, `${month(`${on}-01`)}, the month of this figure`];
      how = `${at.text} is CPI-U for ${month(`${on}-01`)} as published`;
    } else {
      if (!y.cpi_complete || !(y.cpi > 0)) {
        const missing = monthsOf(y).find((m) => !y.cpi_months.some(([k]) => k === m) && !y.cpi_never.includes(m));
        return { reason: missing ? PRICE_WAIT(missing) : NONE(fy, 'price index') };
      }
      [index, shown, of, how] = [y.cpi, index3(y.cpi), 'the months this amount covers', meanWords(y)];
    }
    const value = (amount * P.base.cpi) / index, unit = `in ${base.fiscal_year} dollars`;
    const made = [`In ${base.fiscal_year} dollars: ${exact(value)} · calculated by OpenGov: ${exact(amount)} × ${index3(P.base.cpi)} ÷ ${shown}, the consumer price index (CPI-U) of fiscal year ${base.fiscal_year} against that of ${of}. ${meanWords(base)}; ${how}. CPI-U is ${cpiWords(P)} · `, link(P.sources.cpi.bls_page, "BLS's series ↗"), ' · ', ...cpiSaved(P, y, base, stock ? on : null)];
    return { value, short: money(value), unit, text: `${money(value)} ${unit}`, made };
  }
  if (mode === 'per_person') {
    const f = P?.sources?.population?.find((x) => x.file === y?.population_file);
    if (!y || !(y.population > 0) || !f) return { reason: NONE(fy, 'population') };
    const value = amount / y.population;
    const made = [`Per person: ${exact(value)} · calculated by OpenGov: ${exact(amount)} ÷ ${people(y.population)}, ${populationWords(y)} · ${f.title} · `, link(f.url, 'the published file ↗'), ' · ', saved(f.raw_path)];
    return { value, short: perHead(value), unit: 'per person', text: `${perHead(value)} per person`, made };
  }
  return { reason: `There is no way of showing amounts called “${mode}”. Shown in dollars.` };
}

/**
 * The saved files of the price index a conversion in real terms reads, each a link: those of the months of the year
 * (`cpi_raw_paths`; two where a fiscal year spans decades), or for a balance the file of its own month (`on`), then those
 * of the base year. Each is named by the months it holds (`sources.cpi.files`). A perspective.json without them links
 * its one `raw_path`.
 */
function cpiSaved(P, y, base, on = null) {
  const c = P.sources.cpi, files = c.files ?? [];
  const ofMonth = (m) => files.find((f) => f.from <= m && m <= f.to)?.raw_path ?? (y.cpi_debt_month?.[0] === m ? y.cpi_debt_raw_path ?? null : null);
  const paths = [...new Set([...(on ? [ofMonth(on)] : y.cpi_raw_paths ?? []), ...(base.cpi_raw_paths ?? [])].filter(Boolean))].sort();
  if (!paths.length) return [saved(c.raw_path)];
  return paths.flatMap((p, i) => {
    const f = files.find((x) => x.raw_path === p);
    return [...(i ? [' · '] : []), saved(p, f ? `see the saved data, ${month(f.from, true)} to ${month(f.to, true)} ↗` : 'see the saved data ↗')];
  });
}

/** The source line of a share of GDP: the amount, the year's GDP, the quarters it is the mean of (or OMB's figure), and a revision since the release before. */
function shareMade(amount, value, y, P) {
  const head = `As a share of GDP: ${gdpShareExact(value)} · calculated by OpenGov: ${exact(amount)} ÷ ${exact(y.gdp)}, the gross domestic product of fiscal year ${y.fiscal_year}`;
  if (y.gdp_source !== 'bea_nipa') {
    // Before fiscal year 1948 BEA has no quarters to average, so GDP is OMB's own figure for the year.
    const c = y.gdp_cell, edition = P.sources?.gdp_early?.edition;
    return [`${head}, as OMB gives it (Historical Tables${edition ? `, Budget for Fiscal Year ${edition}` : ''}, Table 10.1${c?.row ? `, row ${c.row}` : ''}, published in ${c?.unit ?? 'billions'}: ${c?.text ?? ''}; BEA's quarterly figures begin with fiscal year 1948) · `, c?.url ? link(c.url, 'the published workbook ↗') : '', c?.url ? ' · ' : '', saved(c?.raw_path ?? P.sources.gdp_early?.raw_path ?? '')];
  }
  const g = P.sources.gdp, q = y.gdp_quarters;
  const out = [`${head}: the mean of the Bureau of Economic Analysis's estimates for its four quarters (${q.map(([p, t]) => `${p} $${t} million`).join(', ')}; series A191RC, current dollars at a seasonally adjusted annual rate), from its release of ${day(y.gdp_release)} · `, link(g.url, "BEA's published file ↗"), ' · ', saved(g.raw_path)];
  if (y.gdp_previous) out.push(` · BEA revised this year's GDP in its release of ${day(y.gdp_release)}: it was ${exact(y.gdp_previous.value)} before, in its release of ${day(y.gdp_previous.release)}. `, link(`${g.alfred}${y.gdp_release}`, 'GDP as of that release, on ALFRED ↗'));
  return out;
}

/**
 * Which ways of showing amounts convert anything for the fiscal years `fys` (the years the page offers): a mode that
 * converts none of them is not offered. Dollars always are.
 */
export function modesOn(P, fys) {
  const ys = fys.map((fy) => yearOf(P, fy)).filter(Boolean);
  return {
    dollars: true,
    share: ys.some((y) => y.gdp_complete && y.gdp > 0),
    real: P?.base?.cpi > 0 && Boolean(yearOf(P, baseOf(P))) && ys.some((y) => y.cpi_complete && y.cpi > 0),
    per_person: ys.some((y) => y.population > 0),
  };
}

/**
 * The headline numbers as `mode` shows them: views.js's, each with its conversion (`conv`) and, when it converts, the
 * number (`text`) and the words under it (`unit`: "of GDP", "2026 dollars", "per person", short enough for three side by side on a phone).
 * One that cannot be converted stays in dollars and says "not converted" under it; the note over the diagram says why.
 */
export function kpisIn(kpis, year, mode, P) {
  return kpis.map((k) => {
    if (mode === 'dollars') return { ...k, conv: null, unit: null };
    const conv = convert(k.sheet.value, year.fiscal_year, mode, P, k.on ? { stock: true, month: k.on.slice(0, 7) } : {});
    return conv.reason ? { ...k, conv, unit: 'not converted' } : { ...k, conv, text: conv.short, unit: unitOf(mode, conv, P) };
  });
}

/** A sentence that follows a colon: its first letter in lower case, unless it begins with a name (OpenGov, BLS, USAspending.gov). */
export const lower = (s) => (/^(OpenGov|[A-Z]{2})/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** What a converted amount is in, in the fewest words: "of GDP", "2026 dollars", "per person". */
const unitOf = (mode, conv, P) => (mode === 'real' ? `${baseOf(P)} dollars` : conv.unit);
/**
 * The sentence the trail adds over the main diagram in a mode other than dollars: the diagram stays in dollars, and each
 * pop-up gives the amount converted. Where the year's amounts cannot be converted, why, in its place; and where only some
 * of the headline numbers can be, which are shown in dollars and why. `kpis` is kpisIn()'s.
 */
export function modeNote(mode, year, P, kpis = []) {
  if (mode === 'dollars') return null;
  const failed = kpis.filter((k) => k.conv?.reason);
  // Nothing of the year converts: one reason alone, a flow's. Its month is the statement's, the earliest missing; total debt's
  // day is later in a year in progress, so its own month is not published either.
  if (failed.length && failed.length === kpis.length) return (failed.find((k) => !k.on) ?? failed[0]).conv.reason;
  const y = yearOf(P, year.fiscal_year);
  const how = { share: 'as a share of GDP: the amount divided by the gross domestic product of the fiscal year', real: `in ${baseOf(P)} dollars, at ${baseWords(P)}`, per_person: `for each person: the amount divided by the Census Bureau's estimate of the population on ${y?.population_date ? day(y.population_date) : 'July 1'}${y?.population_substitute ? ', the newest it had published when OpenGov last downloaded its estimates' : ''}` }[mode];
  return [`The diagram stays in dollars of ${year.fiscal_year}. Each pop-up gives the amount ${how}.`, ...failed.map((k) => `${k.label}: ${lower(k.conv.reason)}`)].join(' ');
}

/** The tag over the main diagram in a mode other than dollars: the diagram stays in dollars; behind it, modeNote()'s sentences. Null in dollars. */
export function modeTag(mode, year, P, kpis = []) {
  const note = modeNote(mode, year, P, kpis);
  return note ? tagOf('kept', 'Diagram in dollars', note) : null;
}

/**
 * The line under a headline number (`key`: receipts, borrowed or debt): one point for each finished year of the index,
 * oldest first, in the way `mode` shows amounts, as the number itself is converted (money over the year with its own
 * year's GDP, prices or population; total debt in real terms with the price index of the month of its figure). A year
 * that cannot be converted is null, a gap in the line. Borrowed is the deficit above zero (minus the balance). The year
 * in progress is never a point. [{ fiscal_year, value }].
 */
export function sparkOf(index, key, mode, P) {
  return (index?.fiscal_years ?? []).filter((y) => y.complete).map((y) => {
    const v = key === 'receipts' ? y.receipts : key === 'borrowed' ? (typeof y.balance === 'number' ? -y.balance : null) : y.debt;
    if (typeof v !== 'number') return { fiscal_year: y.fiscal_year, value: null };
    if (mode === 'dollars') return { fiscal_year: y.fiscal_year, value: v };
    const c = convert(v, y.fiscal_year, mode, P, key === 'debt' && y.debt_date ? { stock: true, month: y.debt_date.slice(0, 7) } : {});
    return { fiscal_year: y.fiscal_year, value: c.reason ? null : c.value };
  });
}

/**
 * The pop-up of a node of the main diagram in a mode other than dollars: the conversion of the amount it gives. The
 * levels from USAspending.gov are converted only when they cover the months of Treasury's statement (`detail.same_period`).
 */
export function nodeConv(view, amount, year, detail, mode, P) {
  if (mode === 'dollars') return null;
  if (/^USAspending/.test(view.headL ?? '') && detail?.same_period === false) return { reason: `USAspending.gov's figures here cover ${detail.period}, not the months of Treasury's statement, so they are not converted. Shown in dollars.` };
  return convert(amount, year.fiscal_year, mode, P);
}

/**
 * What a section that stays in dollars says in a mode that converts: its lists and steps add up in dollars, so the switch
 * does not change them. A section that ends with a chart since 1940 (`chart`) says that the chart follows the switch.
 */
const DOLLARS_ONLY = {
  debt: 'This section stays in dollars of each year whatever Show amounts as says: its lists and Table 6’s steps each add up in dollars.',
  interest: 'This section stays in dollars of each year whatever Show amounts as says: its steps add up in dollars. The rates are percentages, as Treasury publishes them.',
  'trust-funds': 'This section stays in dollars of each year whatever Show amounts as says: what each fund took in, paid out and held adds up in dollars.',
};
const WITH_CHART = {
  debt: 'Its lists and Table 6’s steps stay in dollars of each year whatever Show amounts as says: each adds up in dollars. The chart of the debt since 1940, at the end, follows Show amounts as.',
  interest: 'Its steps stay in dollars of each year whatever Show amounts as says: they add up in dollars. The rates are percentages, as Treasury publishes them. The chart of interest since 1940, at the end, follows Show amounts as.',
};
export const dollarsOnly = (id, mode, { chart = false } = {}) => (mode === 'dollars' ? null : (chart && WITH_CHART[id]) || DOLLARS_ONLY[id] || null);
/** The tag at the top of a section that stays in dollars, in a mode that converts: "In dollars", with dollarsOnly()'s sentences behind it. Null in dollars. */
export const dollarsOnlyTag = (id, mode, opts = {}) => { const words = dollarsOnly(id, mode, opts); return words ? tagOf('kept', 'In dollars', words) : null; };

const TREND_WORDS = { share: 'as a share of GDP', per_person: 'per person' };
/** What each mode divides or multiplies by, for the line under a point of a chart of years. */
export function trendHint(mode, fy, P) {
  const y = yearOf(P, fy);
  if (mode === 'share') return y?.gdp_source === 'bea_nipa' || !y ? `Calculated by OpenGov with BEA's GDP for fiscal year ${fy}` : `Calculated by OpenGov with OMB's GDP for fiscal year ${fy} (Historical Tables, Table 10.1)`;
  if (mode === 'real') return fy === baseOf(P) ? `Fiscal year ${fy} is the year whose dollars these are` : `Calculated by OpenGov with CPI-U: fiscal year ${fy}'s prices against fiscal year ${baseOf(P)}'s`;
  return `Calculated by OpenGov with the Census Bureau's population on ${day(y.population_date)}`;
}

/** Runs of neighbouring years, as [first, last] of each run. */
const runsOf = (fys) => fys.reduce((out, fy) => { const last = out.at(-1); if (last && fy === last[1] + 1) last[1] = fy; else out.push([fy, fy]); return out; }, []);
const span = ([a, b]) => (a === b ? `${a}` : `${a} to ${b}`);
const BASIS = (b) => b.replace(/^resident population/, 'the resident population').replace(/; excludes Alaska and Hawaii$/, ', without Alaska and Hawaii');
/**
 * How every year of a chart is converted in `mode`, in a sentence or two, for the years drawn (`fys`): what GDP is (BEA's
 * mean of four quarters, or OMB's figure for the years before BEA's quarters), the price index, or the population (and,
 * where the years drawn span more than one, what the Census Bureau's count covers in each).
 */
export function howConverted(mode, fys, P) {
  if (mode === 'share') {
    const omb = fys.filter((fy) => yearOf(P, fy)?.gdp_source === 'omb_historical_tables');
    return `Each year is divided by its own gross domestic product (BEA, the mean of its four quarters${omb.length ? `; for ${runsOf(omb).map(span).join(' and ')}, OMB's figure in its Historical Tables, Table 10.1, since BEA's quarters begin later` : ''}).`;
  }
  if (mode === 'real') return `Each year is converted from its own average consumer prices to ${baseWords(P)}.`;
  const groups = [];
  for (const fy of fys) { const b = yearOf(P, fy)?.population_basis ?? null, last = groups.at(-1); if (last && last.basis === b) last.to = fy; else groups.push({ basis: b, from: fy, to: fy }); }
  const counts = groups.length > 1 ? ` The count is ${groups.map((g, i) => `${i === groups.length - 1 && i ? 'and ' : ''}${BASIS(g.basis ?? 'not given')} for ${span([g.from, g.to])}`).join('; ')}.` : '';
  return `Each year is divided by the Census Bureau's estimate of the population on the July 1 inside it.${counts}`;
}

/**
 * The chart of the gap (finished years) as `mode` shows it. For each year, what is drawn: money in, money out and the
 * balance converted, or nulls where the year cannot be converted (the line has a gap there and the caption says why).
 * Also the caption over the chart, the labels at the end of the lines (one line of words in dollars, two otherwise: the
 * amount, then what it is in), and the tooltip of each year: [title, amount, the line under it], which ends with where
 * the year's amounts come from (a row's `source`). `moves` are the words for how total debt moved into each year (by
 * default from the row before); `intro` is a sentence for the caption on where the amounts come from; `extra(i)` is more
 * for the line under a year's tooltip (where two compilers meet, both).
 */
export function trendIn(rows, year, mode, P, { moves = null, intro = null, extra = () => null } = {}) {
  // In dollars: where the amounts come from, then how total debt moved (a row from another compiler than Treasury names
  // Treasury's total debt as Treasury's, `debtWords`). Converted: how, then where from.
  const hint = (i, ...parts) => parts.concat(extra(i)).filter(Boolean).join(' · ') || null;
  if (mode === 'dollars') {
    const m = moves ?? debtMoves(rows), last = rows.at(-1);
    const w = rows.reduce((a, r, i) => (typeof r.balance === 'number' && r.balance < 0 && (a === null || r.balance < rows[a].balance) ? i : a), null);
    return {
      mode, points: rows.map((r) => ({ fiscal_year: r.fiscal_year, receipts: r.receipts, outlays: r.outlays, balance: r.balance })),
      widest: w === null ? null : { at: w, fiscal_year: rows[w].fiscal_year, value: Math.abs(rows[w].balance), short: money(Math.abs(rows[w].balance)) },
      notDrawn: [], debtNote: gapDebt(rows, year),
      caption: gapCaption(rows, year, { intro }),
      ends: last ? { out: [`Out ${money(last.outlays)}`], in: [`In ${money(last.receipts)}`], at: rows.length - 1 } : null,
      tip: (i) => { const r = rows[i]; return [`${r.fiscal_year}: in ${money(r.receipts)}, out ${money(r.outlays)}`, `${r.balance < 0 ? 'Gap' : 'Surplus'} ${money(Math.abs(r.balance))}`, hint(i, r.source, m[r.fiscal_year] ? `${r.debtWords ?? 'Total debt'} ${m[r.fiscal_year]}` : null)]; },
    };
  }
  const conv = rows.map((r) => {
    const [i, o, g] = [r.receipts, r.outlays, Math.abs(r.balance)].map((v) => convert(v, r.fiscal_year, mode, P));
    return { r, i, o, g, reason: i.reason ?? o.reason ?? g.reason ?? null };
  });
  const points = conv.map(({ r, i, o, g, reason }) => (reason ? { fiscal_year: r.fiscal_year, receipts: null, outlays: null, balance: null } : { fiscal_year: r.fiscal_year, receipts: i.value, outlays: o.value, balance: Math.sign(r.balance) * g.value }));
  const what = TREND_WORDS[mode] ?? `in ${baseOf(P)} dollars`;
  const drawn = conv.filter((c) => !c.reason);
  // The widest gap is found in the amounts as shown, which need not be the widest in dollars.
  const worst = drawn.reduce((a, c) => (!a || Math.sign(c.r.balance) * c.g.value < Math.sign(a.r.balance) * a.g.value ? c : a), null);
  const lastAt = conv.findLastIndex((c) => !c.reason), last = conv[lastAt];
  const how = howConverted(mode, drawn.map((c) => c.r.fiscal_year), P);
  const stand = mode === 'per_person' ? drawn.filter((c) => yearOf(P, c.r.fiscal_year)?.population_substitute).map((c) => `${c.r.fiscal_year} divides by the population on ${day(yearOf(P, c.r.fiscal_year).population_date)}, the newest the Census Bureau had published when OpenGov last downloaded its estimates.`) : [];
  const left = conv.filter((c) => c.reason).map((c) => `${c.r.fiscal_year} is not drawn: ${lower(c.reason.replace(/ Shown in dollars\.$/, ''))}`);
  const debt = gapDebt(rows, year);
  const gaps = conv.map((c) => ({ fy: c.r.fiscal_year, gap: c.reason ? null : -Math.sign(c.r.balance) * c.g.value, text: c.reason ? null : c.g.text }));
  const caption = [
    `The shaded area is the gap between what was spent and what was collected each year, ${what}: the deficit.`, intro,
    worst ? `The widest gap was in ${worst.r.fiscal_year}: ${worst.g.text}.` : null,
    year.complete ? widestSince(gaps, year.fiscal_year) : null,
    how, ...stand, ...left,
    debt ? `In dollars of each year, ${lower(debt)}` : null,
  ].filter(Boolean).join(' ');
  const at = worst && worst.r.balance < 0 ? conv.indexOf(worst) : -1;
  return {
    mode, points, caption,
    // The widest gap as shown (a deficit), and each year that cannot be converted with the reason, as the caption gives them.
    widest: at < 0 ? null : { at, fiscal_year: worst.r.fiscal_year, value: worst.g.value, short: worst.g.short },
    notDrawn: conv.filter((c) => c.reason).map((c) => ({ fiscal_year: c.r.fiscal_year, words: `${c.r.fiscal_year} is not drawn: ${lower(c.reason.replace(/ Shown in dollars\.$/, ''))}` })),
    debtNote: debt ? `In dollars of each year, ${lower(debt)}` : null,
    // Under each end label, what the amount is in: as short as the headline's, so the chart keeps its width on a phone.
    ends: last ? { out: [`Out ${last.o.short}`, unitOf(mode, last.o, P)], in: [`In ${last.i.short}`, unitOf(mode, last.i, P)], at: lastAt } : null,
    tip: (k) => {
      const { r, i, o, g, reason } = conv[k];
      if (reason) return [`${r.fiscal_year}: in ${money(r.receipts)}, out ${money(r.outlays)}`, `${r.balance < 0 ? 'Gap' : 'Surplus'} ${money(Math.abs(r.balance))}`, hint(k, reason, r.source)];
      const title = mode === 'real' ? `${r.fiscal_year}: in ${i.short}, out ${o.short}, ${i.unit}` : `${r.fiscal_year}: in ${i.text}, out ${o.text}`;
      return [title, `${r.balance < 0 ? 'Gap' : 'Surplus'} ${g.text}`, hint(k, trendHint(mode, r.fiscal_year, P), r.source)];
    },
  };
}
