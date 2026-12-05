/* ==========================================================================
   Bridge 3D — light characters, sectors and ranges
   --------------------------------------------------------------------------
   One light record serves every station: the ECDIS draws and describes it,
   the 3D window shows it, the pick report lists it. Each record keeps the
   chart abbreviation (IALA / INT 1 style, e.g. "Q(6)+LFl W 15s"), which is
   parsed here into on/off steps with a colour per flash.

   Sectors are given as on charts: true bearings FROM SEAWARD towards the
   light, clockwise from `from` to `to`. An observer outside every sector
   sees the light obscured.

   Ranges: the nominal range (luminous range in 10 NM meteorological
   visibility) is turned into a light intensity and back into the luminous
   range for the present visibility with Allard's law, as in IALA's
   luminous-range diagram; the geographic range limits it by the heights of
   the light and the eye.
   ========================================================================== */

export const COLOUR_LETTER = Object.freeze({ white: 'W', red: 'R', green: 'G', yellow: 'Y', blue: 'Bu', violet: 'Vi', orange: 'Or' });
const LETTER_COLOUR = Object.freeze({ W: 'white', R: 'red', G: 'green', Y: 'yellow', Bu: 'blue', Vi: 'violet', Or: 'orange' });

/**
 * Flash and eclipse lengths (s) this simulator uses where the chart gives
 * only the class and period. These are the exercise's timings after the
 * IALA rhythm classes (quick 60/min, very quick 120/min, ultra quick 240/min,
 * long flash at least 2 s), not values from a light list.
 */
export const TIMING = Object.freeze({
  flash: 0.5, flashGap: 1, compositeGap: 2.5,
  quick: [0.4, 0.6], veryQuick: [0.2, 0.3], ultraQuick: [0.1, 0.15],
  longFlash: 2, occultation: 1, dot: 0.5, dash: 1.5, morseGap: 0.5
});

const MORSE = Object.freeze({
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', K: '-.-', N: '-.', O: '---',
  P: '.--.', R: '.-.', S: '...', T: '-', U: '..-', W: '.--', X: '-..-', Y: '-.--', Z: '--..'
});

const KINDS = ['IVQ', 'IUQ', 'IQ', 'UQ', 'VQ', 'LFl', 'FFl', 'Fl', 'Iso', 'Oc', 'Mo', 'Q', 'F'];
const QUICK = { Q: 'quick', VQ: 'veryQuick', UQ: 'ultraQuick', IQ: 'quick', IVQ: 'veryQuick', IUQ: 'ultraQuick' };

/** Splits a run of colour letters such as "WRG" or "BuY" into colour names. */
function colourList(letters) {
  const out = [];
  for (let i = 0; i < letters.length;) {
    const two = letters.slice(i, i + 2);
    if (LETTER_COLOUR[two] && two.length === 2) { out.push(LETTER_COLOUR[two]); i += 2; }
    else if (LETTER_COLOUR[letters[i]]) { out.push(LETTER_COLOUR[letters[i]]); i++; }
    else throw new SyntaxError(`Unknown light colour letter in "${letters}"`);
  }
  return out;
}

/**
 * Parses a light character such as "Fl(2) G 10s", "Fl(2)G.10s", "Q(6)+LFl W 15s",
 * "VQ(9) W 10s", "Mo(A) W 8s", "Fl(2+1) R 10s", "Al.Fl WR 5s", "Iso Y 2s" or "F R".
 * `sequence` is the light list's flash sequence, e.g. "0.5+(2)+0.5+(7)", and
 * replaces the modelled timing when it adds up to the period.
 * @returns {{text:string, kind:string, group:string|null, extra:string|null, alternating:boolean,
 *   colours:string[], period:number, cycle:number, steps:{on:boolean, d:number, colour:string|null}[]}}
 */
export function parseLight(text, sequence = null) {
  let s = String(text).trim();
  let alternating = false;
  const al = /^Al[.\s]*/.exec(s);
  if (al) { alternating = true; s = s.slice(al[0].length); }
  let kind = KINDS.find((k) => s.startsWith(k));
  // "Al.WR 4s" with no class letters is an alternating fixed light.
  if (!kind && alternating) kind = 'F';
  else if (!kind) throw new SyntaxError(`Unrecognised light character: ${text}`);
  else s = s.slice(kind.length);
  let group = null, extra = null;
  const g = /^\(([^)]+)\)/.exec(s);
  if (g) { group = g[1].trim(); s = s.slice(g[0].length); }
  const plus = /^\s*\+\s*(LFl|Fl)/.exec(s);
  if (plus) { extra = plus[1]; s = s.slice(plus[0].length); }
  const rest = /^[.\s]*((?:Bu|Vi|Or|W|R|G|Y)*)[.\s]*(?:(\d+(?:\.\d+)?)\s*s)?/.exec(s);
  const colours = rest[1] ? colourList(rest[1]) : ['white'];
  const period = rest[2] ? Number(rest[2]) : 0;
  if (kind === 'Mo' && !(group && [...group].every((c) => MORSE[c]))) throw new SyntaxError(`Morse light without a letter: ${text}`);
  if (kind !== 'Mo' && group && !/^\d+(\+\d+)*$/.test(group)) throw new SyntaxError(`Unrecognised light group: ${text}`);

  let steps = fromSequence(sequence, period) ?? modelSteps(kind, group, extra, period);
  const used = steps.reduce((sum, p) => sum + p.d, 0);
  // Several colours on one flash pattern alternate only for "Al."; otherwise they are sector colours.
  const flashColours = alternating ? colours : [colours[0]];
  steps = colourSteps(steps, flashColours);
  const cycle = steps.reduce((sum, p) => sum + p.d, 0);
  return { text: String(text).trim(), kind, group, extra, alternating, colours, period: period || (Number.isFinite(used) ? used : 0), periodCharted: period > 0, cycle, steps };
}

function fromSequence(sequence, period) {
  if (!sequence) return null;
  const parts = String(sequence).split('+').map((p) => p.trim());
  const steps = [];
  for (const p of parts) {
    const m = /^(\()?(\d+(?:\.\d+)?)\)?$/.exec(p);
    if (!m) return null;
    steps.push({ on: !m[1], d: Number(m[2]) });
  }
  const total = steps.reduce((sum, p) => sum + p.d, 0);
  if (!steps.length || (period && Math.abs(total - period) > 0.05)) return null;
  return steps;
}

function modelSteps(kind, group, extra, period) {
  const T = TIMING;
  const steps = [];
  const on = (d) => steps.push({ on: true, d });
  const off = (d) => steps.push({ on: false, d });
  const pad = (fallback) => {
    const used = steps.reduce((sum, p) => sum + p.d, 0);
    const want = period || used + fallback;
    if (want > used) {
      if (steps.length && !steps[steps.length - 1].on) steps[steps.length - 1].d += want - used;
      else off(want - used);
    }
  };
  const parts = (group ?? '1').split('+').map(Number);
  if (kind === 'F' || kind === 'FFl') { on(1); return steps; }
  if (kind === 'Iso') { const p = period || 4; on(p / 2); off(p / 2); return steps; }
  if (kind === 'Oc') {
    const n = parts.reduce((a, b) => a + b, 0);
    if (n <= 1) { const p = period || 4; const dark = Math.min(T.occultation, p * 0.25); on(p - dark); off(dark); return steps; }
    for (let i = 0; i < n; i++) { off(T.occultation); if (i < n - 1) on(T.occultation); }
    const used = steps.reduce((sum, p) => sum + p.d, 0);
    on(Math.max(T.occultation, (period || used + 4) - used));
    return steps;
  }
  if (kind === 'Mo') {
    [...group].forEach((letter, li) => {
      if (li) steps[steps.length - 1].d += T.dash;
      [...MORSE[letter]].forEach((sym) => { on(sym === '.' ? T.dot : T.dash); off(T.morseGap); });
    });
    pad(3);
    return steps;
  }
  if (QUICK[kind]) {
    const [a, b] = T[QUICK[kind]];
    if (kind.startsWith('I')) {
      // Interrupted quick: quick flashes for two thirds of the period, then an eclipse.
      const p = period || 10;
      const n = Math.max(1, Math.floor((p * 2 / 3) / (a + b)));
      for (let i = 0; i < n; i++) { on(a); off(b); }
      pad(p / 3);
      return steps;
    }
    if (!group && !period && !extra) { on(a); off(b); return steps; }
    parts.forEach((n, k) => { for (let i = 0; i < n; i++) { on(a); off(b); } if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap; });
    if (extra) { on(extra === 'LFl' ? T.longFlash : T.flash); off(b); }
    pad(1);
    return steps;
  }
  const flashLen = kind === 'LFl' ? T.longFlash : T.flash;
  const gapLen = kind === 'LFl' ? T.longFlash : T.flashGap;
  parts.forEach((n, k) => {
    for (let i = 0; i < n; i++) { on(flashLen); off(gapLen); }
    if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap;
  });
  pad(kind === 'LFl' ? 6 : 4);
  return steps;
}

/** Gives each lit step its colour; repeats the pattern until alternating colours line up again. */
function colourSteps(steps, colours) {
  const lit = steps.filter((p) => p.on).length || 1;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const repeat = colours.length / gcd(lit, colours.length);
  const out = [];
  let k = 0;
  // An alternating fixed light ("Al.WR") shows each colour for an equal share.
  if (steps.length === 1 && steps[0].on) {
    for (const c of colours) out.push({ on: true, d: colours.length > 1 ? 2 : steps[0].d, colour: c });
    return out;
  }
  for (let r = 0; r < repeat; r++) {
    for (const p of steps) out.push({ on: p.on, d: p.d, colour: p.on ? colours[k++ % colours.length] : null });
  }
  return out;
}

/** Colour shown at time t (s), or null during an eclipse. */
export function colourAt(character, t) {
  const { steps, cycle } = character;
  if (steps.length === 1) return steps[0].on ? steps[0].colour : null;
  let x = ((t % cycle) + cycle) % cycle;
  for (const p of steps) {
    if (x < p.d) return p.on ? p.colour : null;
    x -= p.d;
  }
  return null;
}

/* ── Sectors ───────────────────────────────────────────────────────────── */

export const norm360 = (a) => ((a % 360) + 360) % 360;

/** Whether bearing b lies in the sector clockwise from `from` to `to` (equal limits: all round). */
export function inSector(b, from, to) {
  const span = norm360(to - from) || 360;
  return norm360(b - from) <= span;
}

/**
 * The part of a light an observer sees: the light itself when it has no
 * sectors, the sector containing the observer's bearing of the light, or
 * null where it is obscured.
 * @param {number} bearingToLight true bearing from the observer to the light (deg)
 */
export function sectorFor(light, bearingToLight) {
  if (!light.sectors?.length) return light;
  for (const s of light.sectors) if (inSector(bearingToLight, s.from, s.to)) return s;
  return null;
}

/* ── Ranges ────────────────────────────────────────────────────────────── */

/** Illuminance threshold at the eye at night (lux) used for nominal ranges (IALA). */
const E_NIGHT = 2e-7;
const ALLARD = 3.43e6;
const T_NOMINAL = Math.pow(0.05, 1 / 10);   // transmissivity per NM in 10 NM meteorological visibility (≈ 0.74)

/** Intensity (cd) of a light of nominal range `nm`. */
export const intensityOf = (nm) => ALLARD * E_NIGHT * nm * nm * Math.pow(T_NOMINAL, -nm);

/** Luminous range (NM) of a light of nominal range `nominalNm` in `visibilityNm` meteorological visibility. */
export function luminousRange(nominalNm, visibilityNm) {
  if (!(nominalNm > 0)) return 0;
  const I = intensityOf(nominalNm);
  const T = Math.pow(0.05, 1 / Math.max(0.02, visibilityNm));
  const seen = (D) => ALLARD * E_NIGHT * D * D * Math.pow(T, -D) <= I;
  let lo = 0, hi = 0.25;
  while (seen(hi) && hi < 200) hi *= 2;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (seen(mid)) lo = mid; else hi = mid; }
  return lo;
}

/** Geographic range (NM) of a light `lightM` metres above the sea seen from an eye `eyeM` metres up. */
export const geographicRange = (lightM, eyeM) => 2.08 * (Math.sqrt(Math.max(0, lightM)) + Math.sqrt(Math.max(0, eyeM)));

/* ── Records ───────────────────────────────────────────────────────────── */

/** Nominal range and focal height to assume where the chart gives none (exercise's guide). */
export const DEFAULTS = Object.freeze({
  buoy: { range: 3, height: 3 }, beacon: { range: 4, height: 6 }, minor: { range: 6, height: 10 }, major: { range: 15, height: 25 }
});

/**
 * One light record from a chart light, buoy or beacon: the parsed character,
 * sectors (each with its own character) and the range and height to use.
 * @param {object} src chart light ({chart, colour, range, height, sectors, sequence}) or a buoy/beacon's `light`
 * @param {'buoy'|'beacon'|'minor'|'major'} platform
 */
export function lightRecord(src, platform) {
  const d = DEFAULTS[platform] ?? DEFAULTS.minor;
  const character = parseLight(src.chart, src.sequence);
  const sectors = (src.sectors ?? []).map((s) => ({
    from: norm360(s.from), to: norm360(s.to), colour: s.colour, range: s.range ?? src.range ?? d.range,
    character: parseLight(s.chart, s.sequence)
  }));
  return {
    chart: src.chart, character, colour: src.colour ?? character.colours[0], colours: character.colours,
    range: src.range ?? null, rangeUsed: src.range ?? Math.max(d.range, ...sectors.map((s) => s.range)),
    height: src.height ?? null, heightUsed: src.height ?? d.height, sectors, platform
  };
}

/** Every lit aid of a chart, as {e, n, name, kind, light} with one light record each. */
export function chartLights(chart) {
  const out = [];
  for (const l of chart.lights ?? []) out.push({ e: l.e, n: l.n, name: l.name, kind: 'light', major: !!l.major, structure: l.structure ?? null, light: lightRecord(l, l.major ? 'major' : 'minor') });
  for (const b of chart.buoys ?? []) if (b.light) out.push({ e: b.e, n: b.n, name: b.name, kind: 'buoy', aid: b, light: lightRecord(b.light, 'buoy') });
  for (const b of chart.beacons ?? []) if (b.light) out.push({ e: b.e, n: b.n, name: b.name, kind: 'beacon', aid: b, light: lightRecord(b.light, 'beacon') });
  return out;
}

/* ── Text ──────────────────────────────────────────────────────────────── */

const fmt = (x) => String(Math.round(x * 10) / 10);

/**
 * Chart label in the INT 1 order: character, colours, period, height, range;
 * e.g. "Fl(2)G.10s9m12M", "Fl.WR.3s11m14/11M", "Q(6)+LFl.W.15s".
 */
export function chartLabel(light) {
  const c = light.character;
  const cls = `${c.alternating ? 'Al.' : ''}${c.kind}${c.group ? `(${c.group})` : ''}${c.extra ? `+${c.extra}` : ''}`;
  const colours = (light.sectors?.length ? [...new Set(light.sectors.map((s) => s.colour))] : c.colours).map((x) => COLOUR_LETTER[x] ?? 'W').join('');
  // No period for a fixed light, nor for one the source gives without (continuous Q, VQ, UQ).
  const period = (c.kind === 'F' && !c.alternating) || c.periodCharted === false ? '' : (c.period ? `.${fmt(c.period)}s` : '');
  const ranges = light.sectors?.length ? [...new Set(light.sectors.map((s) => s.range).filter(Boolean))] : (light.range ? [light.range] : []);
  return `${cls}.${colours}${period}${light.height ? `${fmt(light.height)}m` : ''}${ranges.length ? `${ranges.join('/')}M` : ''}`;
}

/** Plain-language description for the pick report and Chart 1. */
export function describeLight(light) {
  const c = light.character;
  const names = {
    F: 'fixed', FFl: 'fixed and flashing', Fl: 'flashing', LFl: 'long-flashing', Iso: 'isophase', Oc: 'occulting', Mo: 'Morse code',
    Q: 'quick', VQ: 'very quick', UQ: 'ultra quick', IQ: 'interrupted quick', IVQ: 'interrupted very quick', IUQ: 'interrupted ultra quick'
  };
  let what = names[c.kind] ?? c.kind;
  if (c.kind === 'Mo') what = `Morse "${c.group}"`;
  else if (c.group) what = `group ${what} (${c.group})`;
  if (c.extra) what += ` plus a ${c.extra === 'LFl' ? 'long flash' : 'flash'}`;
  if (c.alternating) what = `alternating ${what}`;
  // Several colours without "Al." are sector colours; say so where the data gives no sector limits.
  const colour = light.sectors?.length ? 'sectored' : c.colours.length > 1 && !c.alternating ? `${c.colours.join('/')} (sector limits not in the data)` : c.colours.join(' and ');
  const parts = [`${colour} ${what}`];
  if (c.period && !(c.kind === 'F' && !c.alternating)) parts.push(c.periodCharted === false ? `${fmt(60 / c.period)} flashes a minute` : `every ${fmt(c.period)} s`);
  if (light.height) parts.push(`${fmt(light.height)} m high`);
  if (light.range) parts.push(`nominal range ${light.range} M`);
  let out = parts.join(', ');
  if (light.sectors?.length) {
    out += `; sectors (from seaward): ${light.sectors.map((s) => `${COLOUR_LETTER[s.colour] ?? 'W'} ${fmt(s.from)}°–${fmt(s.to)}°${s.range ? ` ${s.range} M` : ''}`).join(', ')}`;
  }
  return out;
}
