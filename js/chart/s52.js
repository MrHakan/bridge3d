/* ==========================================================================
   Bridge 3D — S-52 presentation rules used by the chart renderer
   --------------------------------------------------------------------------
   Colour tokens for the three day/dusk/night tables, the depth-area shading
   (two or four shades about the mariner's safety contour), the safety-contour
   choice (the next deeper contour available in the data when the chosen
   value is not), the IMO display categories and SCAMIN. The colour values
   are the S-52 Presentation Library tables (DAY_BRIGHT, DUSK, NIGHT); see
   THIRD_PARTY_NOTICES for where they were read from.
   ========================================================================== */

export const TOKENS = ['NODTA', 'CHBLK', 'CHGRD', 'CHGRF', 'CHRED', 'CHGRN', 'CHYLW', 'CHMGD', 'CHMGF', 'CHBRN', 'CHWHT',
  'LANDA', 'LANDF', 'CSTLN', 'SNDG1', 'SNDG2', 'DEPSC', 'DEPCN', 'DEPDW', 'DEPMD', 'DEPMS', 'DEPVS', 'DEPIT',
  'TRFCD', 'TRFCF', 'ISDNG', 'DNGHL', 'LITRD', 'LITGN', 'LITYW', 'ARPAT', 'NINFO', 'RESBL', 'PLRTE', 'APLRT',
  'PSTRK', 'SHIPS', 'UINFD', 'UIBCK', 'UINFF', 'UIAFD', 'UINFR', 'UINFG', 'UINFO', 'UIBDR', 'CURSR', 'RADHI',
  'RADLO', 'SCLBR', 'CHCOR', 'OUTLW', 'RESGR', 'SYTRK', 'UINFB', 'UINFM', 'UIAFF', 'OUTLL', 'ADINF', 'BKAJ1', 'BKAJ2'];

const TABLE = {
  day: '#a3b4b7 #070707 #7d898c #a3b4b7 #f15469 #68e456 #f4da48 #c545c3 #d3a6e9 #b19139 #d4eaee #c9b97a #8b661f #525a5c #7d898c #070707 #525a5c #7d898c #d4eaee #bad5e1 #98c5f2 #73b6ef #83b295 #c545c3 #d3a6e9 #c545c3 #f15469 #f15469 #68e456 #f4da48 #3fa56f #eb7d36 #3a78f0 #dc4025 #eb7d36 #070707 #070707 #070707 #d4eaee #7d898c #73b6ef #f15469 #68e456 #eb7d36 #7d898c #eb7d36 #68e456 #3f8a34 #eb7d36 #eb7d36 #070707 #7d898c #7d898c #3a78f0 #c545c3 #c9b97a #c9b97a #b29f34 #070707 #232728',
  dusk: '#292e2e #363c3d #363c3d #292e2e #501c23 #234c1d #514918 #4a3a51 #3a1439 #362c11 #474e4f #2c291b #4c3811 #363c3d #292e2e #474e4f #363c3d #292e2e #070707 #0c0e0f #151b21 #16232f #15251f #4a3a51 #3a1439 #4a3a51 #501c23 #501c23 #234c1d #514918 #1a452f #4b2613 #132850 #49150c #4b2613 #474e4f #474e4f #474e4f #070707 #292e2e #16232f #501c23 #234c1d #4b2613 #363c3d #4b2613 #234c1d #152e11 #4b2613 #4b2613 #070707 #292e2e #292e2e #132850 #3a1439 #2c291b #2c291b #3b3511 #070707 #0b0d0d',
  night: '#070707 #1f2223 #1f2223 #101212 #3b110a #162207 #29210a #341234 #341234 #0f0d05 #252929 #0d0a08 #171105 #252929 #1f2223 #2b3030 #252929 #1f2223 #070707 #070707 #030413 #030413 #080b09 #3a143a #341234 #341234 #3b110a #3b110a #162207 #29210a #0c1f15 #341c0c #151d45 #42130b #341c0c #252929 #252929 #2b3030 #070707 #1f2223 #030413 #3b110a #162207 #341c0c #1f2223 #341c0c #162207 #0a1003 #341c0c #341c0c #070707 #101212 #1f2223 #151d45 #341234 #0d0a08 #0d0a08 #29210a #070707 #070808'
};

/** palette name → { TOKEN: '#rrggbb' } */
export const PALETTES = Object.freeze(Object.fromEntries(Object.entries(TABLE).map(([name, list]) => {
  const values = list.split(' ');
  if (values.length !== TOKENS.length) throw new Error(`S-52 table ${name}: ${values.length} colours for ${TOKENS.length} tokens`);
  return [name, Object.freeze(Object.fromEntries(TOKENS.map((t, i) => [t, values[i]])))];
})));

/** The brilliance step (index into BRILL_FACTORS) the settings `S` give the palette `id`; DAY has none. */
export const brillOf = (S, id = S.palette) => (id === 'dusk' ? S.brillDusk : id === 'night' ? S.brillNight : null);

const brightened = new Map();
/**
 * The palette the settings `S` draw in: their S-52 table at their brilliance, each made once. The no-data fill
 * (NODTA, the dusk table's lightest) is raised half as many steps: off the chart it would otherwise be the
 * brightest thing on a dark display.
 */
export function paletteFor(S) {
  const base = PALETTES[S.palette] ?? PALETTES.day;
  const k = BRILL_FACTORS[brillOf(S)] ?? 1;
  if (k === 1) return base;
  const key = `${S.palette}:${k}`;
  let p = brightened.get(key);
  if (!p) brightened.set(key, (p = Object.freeze(Object.fromEntries(Object.entries(base).map(([t, hex]) => [t, brighten(hex, t === 'NODTA' ? Math.sqrt(k) : k)])))));
  return p;
}

export const PALETTE_IDS = Object.freeze(['day', 'dusk', 'night']);

/**
 * Display brilliance (IEC 62288: a display's brilliance can be adjusted). DUSK and NIGHT, as calibrated, are for a
 * darkened bridge and eyes adapted to it; in a lit room, or next to brighter panels, they read as black. Each step
 * up doubles the light of every colour, as a brighter backlight would: in linear light, hue and order kept, black
 * still the darkest. Step 1 is the table as calibrated. DAY is always as calibrated.
 */
export const BRILL_FACTORS = Object.freeze([1, 2, 4, 8, 16]);

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** `#rrggbb` with its light times `k`; a channel that would pass full takes the others down with it (hue kept). */
export function brighten(hex, k) {
  const rgb = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255) * k);
  const over = Math.max(1, ...rgb);
  return `#${rgb.map((c) => Math.round(gamma(c / over) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** IMO display categories: each category shows everything of the ones before it. */
export const CATEGORIES = Object.freeze(['base', 'standard', 'all']);
export const CATEGORY_LABEL = Object.freeze({ base: 'IMO BASE', standard: 'IMO STND', all: 'IMO ALL' });

/** What each layer needs, after S-52's assignment of objects to display categories. */
export const LAYER_CATEGORY = Object.freeze({
  depthAreas: 'base', land: 'base', coastline: 'base', safetyContour: 'base', dangers: 'base',
  aids: 'standard', bridges: 'standard', anchorages: 'standard', cautions: 'standard', lights: 'standard', tss: 'standard',
  // Chart objects from the seamarks (data/areas/*.json `objects`): IMO's Standard Display has the prohibited and
  // restricted areas, the limits of fairways and channels and the routeing; cables and pipelines are Other (ALL).
  restricted: 'standard', routeing: 'standard', pilots: 'standard', obstructions: 'standard',
  // A berth's bollards, numbers and name (S-52 MORFAC, BERTHS); its dredged water and quay are Base.
  berths: 'all',
  contours: 'all', soundings: 'all', cables: 'all', lightDescriptions: 'all', names: 'all', graticule: 'all'
});

export function layerVisible(layer, settings) {
  const need = LAYER_CATEGORY[layer];
  if (!need || need === 'base') return true;      // Display Base can never be removed
  if (settings.custom && layer in settings.custom) return settings.custom[layer];
  return CATEGORIES.indexOf(settings.category) >= CATEGORIES.indexOf(need);
}

/**
 * SCAMIN (S-57): the smallest scale, as its denominator, at which an object still shows; zoomed out past it, the
 * object leaves the display. The open data carries none, so each class gets one of the scales in S-65's table
 * (1:22 000, 45 000, 90 000, 180 000, 350 000 …, the 1.5, 3, 6, 12, 24 NM ranges) for a chart compiled at approach
 * scale (render.js COMPILATION_SCALE): what a ship coming in needs stays to the coastal scales, the fine detail to
 * the approach ones. Display Base, the TSS, contours and soundings (thinned by scale on their own) have none. An
 * object's own `scamin` wins over its class's.
 */
export const SCAMIN = Object.freeze({
  anchorages: 350000, cautions: 350000, bridges: 350000, pilots: 350000,
  aids: 180000, restricted: 180000, routeing: 180000,
  obstructions: 90000, cables: 90000
});

/** Whether an object of `layer` shows at the scale 1:`ratio`; with SCAMIN off in the settings, every one does. */
export function scaminVisible(layer, ratio, settings, own) {
  if (settings.scamin === false) return true;
  const min = own ?? SCAMIN[layer];
  return min == null || ratio <= min;
}

// The chart opens on IMO ALL; STND DISP (js/ecdis.js) still returns to the IMO Standard Display.
export const DEFAULT_SETTINGS = Object.freeze({
  palette: 'day', category: 'all', custom: null, scamin: true,
  // Brilliance steps for DUSK and NIGHT (BRILL_FACTORS): ×4 and ×8, readable on a screen in a lit room.
  brillDusk: 2, brillNight: 3,
  shades: 4, shallowPattern: false,
  shallowContour: 2, safetyContour: 30, deepContour: 30, safetyDepth: 30
});

/**
 * The safety contour actually drawn: the chosen value if a contour of that
 * depth exists, otherwise the next deeper one; with none deeper, the deepest.
 */
export function effectiveSafetyContour(chosen, available) {
  const sorted = [...available].map(Number).sort((a, b) => a - b);
  return sorted.find((d) => d >= chosen) ?? sorted[sorted.length - 1] ?? chosen;
}

/** Depth-area colour token for an area whose shallowest depth is `drval1` (m). */
export function depthToken(drval1, s, safety = s.safetyContour) {
  if (drval1 < 0) return 'DEPIT';
  if (s.shades === 2) return drval1 < safety ? 'DEPVS' : 'DEPDW';
  if (drval1 < s.shallowContour) return 'DEPVS';
  if (drval1 < safety) return 'DEPMS';
  if (drval1 < s.deepContour) return 'DEPMD';
  return 'DEPDW';
}

/** Sounding colour: shallower than the safety depth is drawn black (SNDG2), deeper grey (SNDG1). */
export const soundingToken = (depth, s) => (depth <= s.safetyDepth ? 'SNDG2' : 'SNDG1');

/** S-52 sounding text: decimetres as a subscript below 31 m. */
export function soundingParts(depth) {
  if (depth >= 31) return { whole: String(Math.round(depth)), tenth: '' };
  const d = Math.round(depth * 10) / 10;
  const whole = Math.floor(d), tenth = Math.round((d - whole) * 10);
  return { whole: String(whole), tenth: tenth ? String(tenth) : '' };
}

export const LIGHT_TOKEN = Object.freeze({ red: 'LITRD', green: 'LITGN', yellow: 'LITYW', white: 'LITYW', orange: 'LITYW' });
