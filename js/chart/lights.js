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
  longFlash: 2, occultation: 1, dot: 0.5, dash: 1.5, morseGap: 0.5,
  // The eclipse that closes a group is at least this many times the eclipses inside it,
  // so the group still reads as a group when the pattern is fitted to a short period.
  groupGap: 2,
  // A fixed and flashing light's steady part, as a share of the flash's intensity.
  fixedPart: 0.45
});

const MORSE = Object.freeze({
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.'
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
 * replaces the modelled timing when it adds up to the period. Without one,
 * the modelled timing is fitted to the charted period, keeping a longer
 * eclipse after each group. The period of an alternating light is its whole
 * colour cycle. Anything this parser cannot show faithfully throws a
 * SyntaxError rather than becoming a different signal.
 * @returns {{text:string, kind:string, group:string|null, extra:string|null, alternating:boolean,
 *   colours:string[], period:number, cycle:number, steps:{on:boolean, d:number, colour:string|null, level:number}[]}}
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
  const rest = /^[.\s]*((?:Bu|Vi|Or|W|R|G|Y)*)[.\s]*(?:(\d+(?:\.\d+)?)\s*s)?[.\s]*/.exec(s);
  if (rest[0].length < s.length) throw new SyntaxError(`Unrecognised light character: ${text}`);
  const colours = rest[1] ? colourList(rest[1]) : ['white'];
  const period = rest[2] ? Number(rest[2]) : 0;
  if (kind === 'Mo' && !(group && [...group].every((c) => MORSE[c]))) throw new SyntaxError(`Morse light without a letter: ${text}`);
  if (kind !== 'Mo' && group && !/^\d+(\+\d+)*$/.test(group)) throw new SyntaxError(`Unrecognised light group: ${text}`);
  if (extra && !QUICK[kind]) throw new SyntaxError(`A "+${extra}" only follows a quick group: ${text}`);

  // Several colours on one flash pattern alternate only for "Al."; otherwise they are sector colours.
  const flashColours = alternating ? colours : [colours[0]];
  // An alternating light's charted period is its whole colour cycle: one pass of the
  // pattern per `repeat` colours, so each pass takes period / repeat.
  const passes = (steps) => flashColours.length / gcd(Math.max(1, steps.filter((p) => p.on).length), flashColours.length);
  let steps = fromSequence(sequence, period);
  // A fixed and flashing light's listed eclipses are its steady part, not darkness.
  if (steps && kind === 'FFl') steps = steps.map((p) => (p.on ? p : { on: true, d: p.d, level: TIMING.fixedPart }));
  if (steps) steps = scaleSteps(steps, 1 / passes(steps));
  else {
    // The pattern at the charted period; if the colours need several passes of it, each pass
    // takes period / passes, and the pattern fitted to that must need the same number of passes.
    steps = modelSteps(kind, group, extra, period, text, flashColours.length);
    const repeat = passes(steps);
    if (repeat > 1) {
      steps = modelSteps(kind, group, extra, period / repeat, text, flashColours.length);
      if (passes(steps) !== repeat) throw new SyntaxError(`${text}: the colours cannot repeat within the charted period`);
    }
  }
  steps = colourSteps(steps, flashColours, period);
  const cycle = steps.reduce((sum, p) => sum + p.d, 0);
  return { text: String(text).trim(), kind, group, extra, alternating, colours, period: period || cycle, periodCharted: period > 0, cycle, steps };
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const scaleSteps = (steps, k) => (k === 1 ? steps : steps.map((p) => ({ ...p, d: p.d * k })));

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

function modelSteps(kind, group, extra, period, text = kind, colourCount = 1) {
  const T = TIMING;
  const steps = [];
  const on = (d, level = 1) => steps.push({ on: true, d, level });
  const off = (d) => steps.push({ on: false, d });
  const sum = () => steps.reduce((a, p) => a + p.d, 0);
  /**
   * Fits the pattern to the period: the closing step (the last) is at least
   * `minClose` and longer than every separator inside the pattern, so the
   * group still reads as a group. A pattern too long for the period is
   * shortened in proportion (`keepOn`: only its eclipses, so a long flash
   * stays long). Quick rhythms have a fixed rate and cannot be shortened.
   */
  const fit = (minClose, fallbackTotal, rigid = false, keepOn = false) => {
    const last = steps[steps.length - 1];
    let inner = 0;
    for (let i = 0; i < steps.length - 1; i++) if (steps[i].on === last.on && (steps[i].level ?? 1) === (last.level ?? 1)) inner = Math.max(inner, steps[i].d);
    last.d = Math.max(last.d, minClose, inner * 1.25);
    const want = period || Math.max(sum(), fallbackTotal);
    const used = sum();
    if (used > want + 1e-9) {
      if (rigid) throw new SyntaxError(`${text}: the rhythm does not fit in ${fmt(want)} s`);
      if (keepOn) {
        const lit = steps.reduce((a, p) => a + (p.on ? p.d : 0), 0);
        if (lit >= want - 0.2) throw new SyntaxError(`${text}: the flashes do not fit in ${fmt(want)} s`);
        const k = (want - lit) / (used - lit);
        for (const p of steps) if (!p.on) p.d *= k;
      } else {
        const k = want / used;
        for (const p of steps) p.d *= k;
      }
    } else last.d += want - used;
    return steps;
  };
  const parts = (group ?? '1').split('+').map(Number);
  if (kind === 'F') { on(1); return steps; }
  if (kind === 'FFl') {
    // A steady light with brighter flashes: a group's flashes are parted by short steady
    // spells, and a long steady spell closes the group.
    parts.forEach((n, k) => {
      for (let i = 0; i < n; i++) { on(T.flash); on(T.flashGap, T.fixedPart); }
      if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap;
    });
    return fit(T.flashGap * T.groupGap, Math.max(5, sum() + 3));
  }
  if (kind === 'Iso') { const p = period || 4; on(p / 2); off(p / 2); return steps; }
  if (kind === 'Oc') {
    const n = parts.reduce((a, b) => a + b, 0);
    if (n <= 1) { const p = period || 4; const dark = Math.min(T.occultation, p * 0.25); on(p - dark); off(dark); return steps; }
    // Each subgroup's occultations, a longer light between subgroups ("Oc(2+1)"), the longest at the end.
    parts.forEach((m, k) => {
      for (let i = 0; i < m; i++) { off(T.occultation); on(T.occultation); }
      if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap;
    });
    return fit(T.occultation * T.groupGap, sum() + 3);
  }
  if (kind === 'Mo') {
    [...group].forEach((letter, li) => {
      if (li) steps[steps.length - 1].d += T.dash;
      [...MORSE[letter]].forEach((sym) => { on(sym === '.' ? T.dot : T.dash); off(T.morseGap); });
    });
    return fit(T.dash, sum() + 3);
  }
  if (QUICK[kind]) {
    const [a, b] = T[QUICK[kind]];
    if (kind.startsWith('I')) {
      // Interrupted quick: quick flashes for two thirds of the period, then an eclipse.
      const p = period || 10;
      const n = Math.max(1, Math.floor((p * 2 / 3) / (a + b)));
      for (let i = 0; i < n; i++) { on(a); off(b); }
      return fit(b, p, true);
    }
    if (!group && !extra) {
      // Continuous quick: its rate is its class; a charted period can only be one flash and eclipse.
      if (period && Math.abs(period - (a + b)) > 0.15 * (a + b)) throw new SyntaxError(`${text}: a continuous ${QUICK[kind] === 'quick' ? 'quick' : QUICK[kind]} light has no ${fmt(period)} s period`);
      if (!period) { on(a); off(b); return steps; }
      on(period * a / (a + b)); off(period * b / (a + b));
      return steps;
    }
    parts.forEach((n, k) => { for (let i = 0; i < n; i++) { on(a); off(b); } if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap; });
    if (extra) { on(extra === 'LFl' ? T.longFlash : T.flash); off(b); }
    return fit(b * T.groupGap, sum() + 1, true);
  }
  const flashLen = kind === 'LFl' ? T.longFlash : T.flash;
  const gapLen = kind === 'LFl' ? T.longFlash : T.flashGap;
  parts.forEach((n, k) => {
    for (let i = 0; i < n; i++) { on(flashLen); off(gapLen); }
    if (k < parts.length - 1) steps[steps.length - 1].d = T.compositeGap;
  });
  const grouped = parts.length > 1 || parts[0] > 1;
  fit(grouped ? gapLen * T.groupGap : gapLen, sum() + (kind === 'LFl' ? 6 : 4) - gapLen, false, kind === 'LFl');
  // A flashing light is lit for clearly less of its period than it is dark (else it reads as
  // occulting): a period too short for that is refused rather than squeezed.
  const lit = steps.reduce((a, p) => a + (p.on ? p.d : 0), 0);
  if (lit >= sum() - lit) throw new SyntaxError(`${text}: a flashing light must be dark for longer than it is lit in ${fmt(sum())} s`);
  return steps;
}

/** Gives each lit step its colour; repeats the pattern until alternating colours line up again. */
function colourSteps(steps, colours, period = 0) {
  const lit = steps.filter((p) => p.on).length || 1;
  const repeat = colours.length / gcd(lit, colours.length);
  const out = [];
  let k = 0;
  // An alternating fixed light ("Al.WR 8s") shows each colour for an equal share of the period.
  if (steps.length === 1 && steps[0].on) {
    for (const c of colours) out.push({ on: true, d: colours.length > 1 ? (period || 4) / colours.length : steps[0].d, colour: c, level: 1 });
    return out;
  }
  for (let r = 0; r < repeat; r++) {
    for (const p of steps) out.push({ on: p.on, d: p.d, colour: p.on ? colours[k++ % colours.length] : null, level: p.on ? p.level ?? 1 : 0 });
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

/**
 * What the light shows over the interval [t0, t1] (s): the share of the
 * interval it is lit, weighted by intensity, and the colour lit longest. A
 * renderer that samples once a frame uses the frame's interval, so a flash
 * shorter than a frame still shows and an eclipse is not bridged. An empty
 * interval gives the instantaneous state.
 * @returns {{level:number, colour:string|null}}
 */
export function lightLevel(character, t0, t1 = t0) {
  const { steps, cycle } = character;
  if (steps.length === 1) return steps[0].on ? { level: steps[0].level ?? 1, colour: steps[0].colour } : { level: 0, colour: null };
  const span = t1 - t0;
  if (!(span > 1e-6)) {
    let x = ((t0 % cycle) + cycle) % cycle;
    for (const p of steps) {
      if (x < p.d) return p.on ? { level: p.level ?? 1, colour: p.colour } : { level: 0, colour: null };
      x -= p.d;
    }
    return { level: 0, colour: null };
  }
  // Whole cycles count in full; only the remainder is walked step by step.
  const whole = Math.floor(span / cycle);
  const rest = span - whole * cycle;
  const byColour = {};
  let lit = 0;
  if (whole > 0) {
    for (const p of steps) {
      if (!p.on) continue;
      lit += whole * p.d * (p.level ?? 1);
      byColour[p.colour] = (byColour[p.colour] ?? 0) + whole * p.d;
    }
  }
  if (rest > 1e-9) {
    const x = (((t1 - rest) % cycle) + cycle) % cycle;
    let i = 0, acc = 0;
    while (i < steps.length - 1 && acc + steps[i].d <= x) acc += steps[i++].d;
    let into = x - acc, left = rest;
    while (left > 1e-9) {
      const p = steps[i];
      const take = Math.max(0, Math.min(left, p.d - into));
      if (take > 0 && p.on) {
        lit += take * (p.level ?? 1);
        byColour[p.colour] = (byColour[p.colour] ?? 0) + take;
      }
      left -= take;
      into = 0;
      i = (i + 1) % steps.length;
    }
  }
  let best = null, bestT = 0;
  for (const c in byColour) if (byColour[c] > bestT) { bestT = byColour[c]; best = c; }
  return { level: lit / span, colour: best };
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
  // `range` is what the source charts (or null); `rangeUsed` adds the exercise default.
  const sectors = (src.sectors ?? []).map((s) => ({
    from: norm360(s.from), to: norm360(s.to), colour: s.colour, range: s.range ?? src.range ?? null,
    rangeUsed: s.range ?? src.range ?? d.range, character: parseLight(s.chart, s.sequence)
  }));
  return {
    chart: src.chart, character, colour: src.colour ?? character.colours[0], colours: character.colours,
    range: src.range ?? null, rangeUsed: src.range ?? Math.max(d.range, ...sectors.map((s) => s.rangeUsed)),
    height: src.height ?? null, heightUsed: src.height ?? d.height, sectors, platform
  };
}

/**
 * Lights whose lamp the 3D scene drew far from the charted elevation (a coarse
 * terrain model, or a source error), keyed by the chart's light: {charted,
 * drawn, ground} in metres. Set by the scene, read by the pick report.
 */
export const drawnElevation = new WeakMap();

/** Every lit aid of a chart, as {e, n, name, kind, light} with one light record each (`src`: the chart's own light). */
export function chartLights(chart) {
  const out = [];
  for (const l of chart.lights ?? []) out.push({ e: l.e, n: l.n, name: l.name, kind: 'light', src: l, major: !!l.major, structure: l.structure ?? null, light: lightRecord(l, l.major ? 'major' : 'minor') });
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
  let colours, ranges;
  if (light.sectors?.length) {
    // Each colour with its longest charted range; the longest-range colour first (IHO S-4 B-471.3),
    // equal ranges in the usual W, R, G order. Assumed ranges are not charted, so they are left out.
    const best = new Map();
    for (const s of light.sectors) best.set(s.colour, Math.max(best.get(s.colour) ?? -1, s.range ?? -1));
    const pairs = [...best].sort((a, b) => b[1] - a[1] || COLOUR_ORDER.indexOf(a[0]) - COLOUR_ORDER.indexOf(b[0]));
    colours = pairs.map(([x]) => COLOUR_LETTER[x] ?? 'W').join('');
    ranges = [];
    for (const [, r] of pairs) if (r > 0 && ranges[ranges.length - 1] !== r) ranges.push(r);
  } else {
    colours = c.colours.map((x) => COLOUR_LETTER[x] ?? 'W').join('');
    ranges = light.range ? [light.range] : [];
  }
  // No period for a fixed light, nor for one the source gives without (continuous Q, VQ, UQ).
  const period = (c.kind === 'F' && !c.alternating) || c.periodCharted === false ? '' : (c.period ? `.${fmt(c.period)}s` : '');
  return `${cls}.${colours}${period}${light.height ? `${fmt(light.height)}m` : ''}${ranges.length ? `${ranges.join('/')}M` : ''}`;
}

const COLOUR_ORDER = ['white', 'red', 'green', 'yellow', 'blue', 'violet', 'orange'];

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
