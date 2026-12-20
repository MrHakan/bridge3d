/**
 * The nautical almanac: the GHA and declination of the sun, the moon, Venus, Mars, Jupiter, Saturn and the
 * 57 navigational stars (and Polaris) at any instant, ported from the ship's compass observation app
 * (MrHakan/SHIP-STUFF, `COMPASS ERROR CALCULATOR/public/almanac.js`), itself the "Celestial 1.xls" Astro-fix
 * sheet's formulas, kept as the sheet has them but for the stars' annual precession in right ascension
 * (the sheet takes the sine of the RA in hours, not degrees: up to 9′ of SHA off by 2026, see starPos):
 *   - GHA Aries: GMST (280.46061837 + 360.98564736629·d) and a nutation correction;
 *   - the sun: low-precision solar longitude to RA and declination;
 *   - the moon: Schlyter's lunar elements with 12 longitude, 5 latitude and 2 distance perturbations;
 *   - the planets: Schlyter's heliocentric elements to geocentric (Jupiter and Saturn perturb each other);
 *   - the stars: the J2000 catalogue with annual precession and nutation.
 * `d` is days since J2000.0 (2000-01-01 12:00 UT). The stars' visual magnitudes (`mag`) are added here for
 * the sky. Kept free of the DOM so node tests can run it.
 */

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
const TWO_PI = 2 * Math.PI;
const sind = x => Math.sin(x * RAD);
const cosd = x => Math.cos(x * RAD);
const mod360 = x => ((x % 360) + 360) % 360;
const mod2pi = x => ((x % TWO_PI) + TWO_PI) % TWO_PI;
const atan2d = (y, x) => Math.atan2(y, x) * DEG;

// Whole days from 2000-01-01 00:00 to the date (= Excel serial − 36526)
function dateSerial2000(y, mo, dd) {
    return (Date.UTC(y, mo - 1, dd) - Date.UTC(2000, 0, 1)) / 86400000;
}

function gmst(d) {
    return mod360(280.46061837 + 360.98564736629 * d);
}

// GHA Aries with nutation correction (Excel M80..W80)
function ghaAries(d) {
    const T = d / 36525;
    const Om = mod360(125.04452 - 1934.136261 * T);
    const L  = mod360(280.4665 + 36000.7698 * T);
    const Lp = mod360(218.3165 + 481267.8813 * T);
    const eps0 = mod360(23.4393 - 0.0000003563 * d);
    const dpsi = -(17.2 * sind(Om) - 1.32 * sind(2 * L) - 0.23 * sind(2 * Lp) + 0.21 * sind(2 * Om));
    const deps = 9.2 * cosd(Om) + 0.57 * cosd(2 * L) + 0.1 * cosd(2 * Lp) - 0.09 * cosd(2 * Om);
    // Workbook adds arcsec to degrees here (U80 = T80 + R80); kept as-is for parity
    const U = deps + eps0;
    const corr = dpsi * cosd(U) / 3600;
    return mod360(gmst(d) - corr);
}

// Sun GHA/Dec (Excel X80..AI80 / AD80)
function sunPos(d) {
    const T = d / 36525;
    const L = mod360(280.461 + 0.9856474 * d);
    const M = mod360(357.528 + 35999.05 * T);
    const C = 1.915 * sind(M) + 0.02 * sind(2 * M);
    const lon = L + C;
    const eps = 23.4393 - 0.0000003563 * d;
    const dec = Math.asin(sind(eps) * sind(lon)) * DEG;
    const ra = mod360(atan2d(cosd(eps) * sind(lon), cosd(lon)));
    return { gha: mod360(gmst(d) - ra), dec: dec };
}

// Kepler's equation — single-pass approximation, as in the workbook
function kepler(M, e) {
    return M + e * Math.sin(M) * (1 + e * Math.cos(M));
}

// Schlyter Sun (basis for geocentric conversion) — Excel AL80..AV80
function schlyterSun(ds) {
    const w = (282.9404 + 0.0000470935 * ds) * RAD;
    const e = 0.016709 - 0.000000001151 * ds;
    const M = mod2pi((356.047 + 0.9856002585 * ds) * RAD);
    const E = kepler(M, e);
    const xv = Math.cos(E) - e;
    const yv = Math.sqrt(1 - e * e) * Math.sin(E);
    return { r: Math.hypot(xv, yv), lon: Math.atan2(yv, xv) + w, M: M, w: w };
}

// Moon GHA/Dec (Excel BE80..DD80)
function moonPos(d) {
    const ds = d + 1.5;
    const eclm = (23.4393 - 0.0000003563 * ds) * RAD;   // AQ80
    const N = (125.1228 - 0.0529538083 * ds) * RAD;
    const i = 5.1454 * RAD;
    const w = (318.0634 + 0.1643573223 * ds) * RAD;
    const a = 60.2666, e = 0.0549;
    const M = mod2pi((115.3654 + 13.0649929509 * ds) * RAD);
    const E = kepler(M, e);
    const x = a * (Math.cos(E) - e);
    const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const v = Math.atan2(y, x), r = Math.hypot(x, y);
    const xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(i));
    const yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(i));
    const zh = r * Math.sin(v + w) * Math.sin(i);
    const lon = atan2d(yh, xh);
    const lat = atan2d(zh, Math.hypot(xh, yh));

    const sun = schlyterSun(ds);
    const Ls = sun.M + sun.w;      // sun mean longitude (BV80)
    const Lm = M + w + N;          // moon mean longitude (BW80)
    const D = Lm - Ls;             // elongation
    const F = Lm - N;              // argument of latitude
    const dlon =
        -1.274 * Math.sin(M - 2 * D) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(sun.M)
        - 0.059 * Math.sin(2 * M - 2 * D) - 0.057 * Math.sin(M - 2 * D + sun.M)
        + 0.053 * Math.sin(M + 2 * D) + 0.046 * Math.sin(2 * D - sun.M)
        + 0.041 * Math.sin(M - sun.M) - 0.035 * Math.sin(D) - 0.031 * Math.sin(M + sun.M)
        - 0.015 * Math.sin(2 * F - 2 * D) + 0.011 * Math.sin(M - 4 * D);
    const dlat =
        -0.173 * Math.sin(F - 2 * D) - 0.055 * Math.sin(M - F - 2 * D)
        - 0.046 * Math.sin(M + F - 2 * D) + 0.033 * Math.sin(F + 2 * D)
        + 0.017 * Math.sin(2 * M + F);
    const rr = r - 0.58 * Math.cos(M - 2 * D) - 0.46 * Math.cos(2 * D);

    const lonr = (dlon + lon) * RAD, latr = (dlat + lat) * RAD;
    const xe = rr * Math.cos(lonr) * Math.cos(latr);
    const ye = rr * Math.sin(lonr) * Math.cos(latr);
    const ze = rr * Math.sin(latr);
    const yq = ye * Math.cos(eclm) - ze * Math.sin(eclm);
    const zq = ye * Math.sin(eclm) + ze * Math.cos(eclm);
    const ra = atan2d(yq, xe);
    const dec = atan2d(zq, Math.hypot(xe, yq));
    // dist: its distance in Earth radii (rr, perturbed), for its horizontal parallax
    return { gha: mod360(gmst(d) - ra), dec: dec, dist: rr };
}

// Orbital elements (Schlyter), value at ds = base + rate·ds
const PLANETS = Object.freeze({
    Venus:   { N: [76.6799, 0.000024659],  i: [3.3946, 0.0000000275],  w: [54.891, 0.0000138374],
               a: 0.72333,  e: [0.006773, -0.000000001302], M: [48.0052, 1.6021302244] },
    Mars:    { N: [49.5574, 0.0000211081], i: [1.8497, -0.0000000178], w: [286.5016, 0.0000292961],
               a: 1.523688, e: [0.093405, 0.000000002516],  M: [18.6021, 0.5240207766] },
    Jupiter: { N: [100.4542, 0.0000276854], i: [1.303, -0.0000001557], w: [273.8777, 0.0000164505],
               a: 5.20256,  e: [0.048498, 0.000000004469],  M: [19.895, 0.0830853001] },
    Saturn:  { N: [113.6634, 0.000023898],  i: [2.4886, -0.0000001081], w: [339.3939, 0.0000297661],
               a: 9.55475,  e: [0.055546, -0.000000009499], M: [316.967, 0.0334442282] }
});

function planetPos(name, d, serial2000) {
    const ds = d + 1.5;
    const ecl = (23.4393 - 0.0000003563 * d) * RAD;     // AC80 (no +1.5 offset)
    const el = PLANETS[name];
    const N = (el.N[0] + el.N[1] * ds) * RAD;
    const i = (el.i[0] + el.i[1] * ds) * RAD;
    const w = (el.w[0] + el.w[1] * ds) * RAD;
    const a = el.a;
    const e = el.e[0] + el.e[1] * ds;
    const M = mod2pi((el.M[0] + el.M[1] * ds) * RAD);
    const E = kepler(M, e);
    const x = a * (Math.cos(E) - e);
    const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const v = Math.atan2(y, x), r = Math.hypot(x, y);
    const xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(i));
    const yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(i));
    const zh = r * Math.sin(v + w) * Math.sin(i);

    // precession-to-date term (Excel DV80 / FC80 / GL80 / HW80), degrees
    const prec = 0.0000382394 * (365.2422 * serial2000 / 365 - ds);
    let lon = atan2d(yh, xh) + prec;
    let lat = atan2d(zh, Math.hypot(xh, yh));

    if (name === 'Jupiter' || name === 'Saturn') {
        const Mj = mod2pi((19.895 + 0.0830853001 * ds) * RAD);
        const Ms = mod2pi((316.967 + 0.0334442282 * ds) * RAD);
        if (name === 'Jupiter') {
            lon += -0.332 * Math.sin(2 * Mj - 5 * Ms - 67.6 * RAD)
                 - 0.056 * Math.sin(2 * Mj - 2 * Ms + 21 * RAD)
                 + 0.042 * Math.sin(3 * Mj - 5 * Ms + 21 * RAD)
                 - 0.036 * Math.sin(Mj - 2 * Ms)
                 + 0.022 * Math.cos(Mj - Ms)
                 + 0.023 * Math.sin(2 * Mj - 3 * Ms + 52 * RAD)
                 - 0.016 * Math.sin(Mj - 5 * Ms - 69 * RAD);
        } else {
            lon += 0.812 * Math.sin(2 * Mj - 5 * Ms - 67.6 * RAD)
                 - 0.229 * Math.cos(2 * Mj - 4 * Ms - 2 * RAD)
                 + 0.119 * Math.sin(Mj - 2 * Ms - 3 * RAD)
                 + 0.046 * Math.sin(2 * Mj - 6 * Ms - 69 * RAD)
                 + 0.014 * Math.sin(Mj - 3 * Ms + 32 * RAD);
            lat += -0.02 * Math.cos(2 * Mj - 4 * Ms - 2 * RAD)
                 + 0.018 * Math.sin(2 * Mj - 6 * Ms - 49 * RAD);
        }
    }

    const xp = r * Math.cos(lon * RAD) * Math.cos(lat * RAD);
    const yp = r * Math.sin(lon * RAD) * Math.cos(lat * RAD);
    const zp = r * Math.sin(lat * RAD);
    const sun = schlyterSun(ds);
    const xg = xp + sun.r * Math.cos(sun.lon + prec * RAD);
    const yg = yp + sun.r * Math.sin(sun.lon + prec * RAD);
    const yq = yg * Math.cos(ecl) - zp * Math.sin(ecl);
    const zq = yg * Math.sin(ecl) + zp * Math.cos(ecl);
    const ra = atan2d(yq, xg);
    const dec = atan2d(zq, Math.hypot(xg, yq));
    // dist: its distance from the Earth in AU, for its horizontal parallax
    return { gha: mod360(gmst(d) - ra), dec: dec, dist: Math.hypot(xg, yg, zp) };
}

// 57 navigational stars — J2000 RA (h,m,s) and Dec (deg, min), from D/E columns.
// excelPrec:true replicates the workbook's precession expressions verbatim.
export const STARS = Object.freeze({
    'Acamar':      { ra: [2, 58, 16],  de: [-40, -18.6], mag: 3.2 },
    'Achernar':    { ra: [1, 37, 43],  de: [-57, -14.6], mag: 0.5 },
    'Acrux':       { ra: [12, 26, 36], de: [-63, -5.5], mag: 0.8 },
    'Adhara':      { ra: [6, 58, 39],  de: [-28, -58.4], mag: 1.5 },
    'Aldebaran':   { ra: [4, 35, 56],  de: [16, 30.5], mag: 0.9 },
    'Alioth':      { ra: [12, 54, 0],  de: [55, 57.4], mag: 1.8 },
    'Alkaid':      { ra: [13, 47, 31], de: [49, 18.7], mag: 1.9 },
    "Al Na'ir":    { ra: [22, 8, 11],  de: [-46, -57.9], mag: 1.7 },
    'Alnilam':     { ra: [5, 36, 13],  de: [-1, -11.7], mag: 1.7 },
    'Alphard':     { ra: [9, 27, 36],  de: [-8, -39.5], mag: 2.0 },
    'Alphecca':    { ra: [15, 34, 39], de: [26, 42.9], mag: 2.2 },
    'Alpheratz':   { ra: [0, 8, 22],   de: [29, 5.5], mag: 2.1 },
    'Altair':      { ra: [19, 50, 45], de: [8, 52.1], mag: 0.8 },
    'Ankaa':       { ra: [0, 26, 16],  de: [-42, -18.7], mag: 2.4 },
    'Antares':     { ra: [16, 29, 22], de: [-26, -25.7], mag: 1.0 },
    'Arcturus':    { ra: [14, 15, 39], de: [19, 11.2], mag: 0.0 },
    'Atria':       { ra: [16, 48, 35], de: [-69, -1.4], mag: 1.9 },
    'Avior':       { ra: [8, 22, 33],  de: [-59, -30.5], mag: 1.9 },
    'Bellatrix':   { ra: [5, 25, 8],   de: [6, 20.9], mag: 1.6 },
    'Betelgeuse':  { ra: [5, 55, 11],  de: [7, 24.3], mag: 0.5 },
    'Canopus':     { ra: [6, 23, 59],  de: [-52, -41.9], mag: -0.7 },
    'Capella':     { ra: [5, 16, 42],  de: [45, 59.9], mag: 0.1 },
    'Deneb':       { ra: [20, 41, 24], de: [45, 16.9], mag: 1.3 },
    'Denebola':    { ra: [11, 49, 3],  de: [14, 34.3], mag: 2.1 },
    'Diphda':      { ra: [0, 43, 34],  de: [-17, -59.4], mag: 2.0 },
    'Dubhe':       { ra: [11, 3, 43],  de: [61, 44.8], mag: 1.8 },
    'Elnath':      { ra: [5, 26, 18],  de: [28, 36.4], mag: 1.7 },
    'Eltanin':     { ra: [17, 56, 34], de: [51, 29.3], mag: 2.2 },
    'Enif':        { ra: [21, 44, 10], de: [9, 52.5], mag: 2.4 },
    'Fomalhaut':   { ra: [22, 57, 37], de: [-29, -37.6], mag: 1.2 },
    'Gacrux':      { ra: [12, 31, 10], de: [-57, -6.4], mag: 1.6 },
    'Gienah':      { ra: [12, 15, 48], de: [-17, -32.3], mag: 2.6 },
    'Hadar':       { ra: [14, 3, 48],  de: [-60, -22], mag: 0.6 },
    'Hamal':       { ra: [2, 7, 10],   de: [23, 27.8], mag: 2.0 },
    'Kaus Australis': { ra: [18, 24, 7], de: [-34, -23], mag: 1.8 },
    'Kochab':      { ra: [14, 50, 39], de: [74, 9.2], mag: 2.1 },
    'Markab':      { ra: [23, 4, 44],  de: [15, 12.3], mag: 2.5 },
    'Menkar':      { ra: [3, 2, 17],   de: [4, 5.2], mag: 2.5 },
    'Menkent':     { ra: [14, 6, 40],  de: [-36, -21.9], mag: 2.1 },
    'Miaplacidus': { ra: [9, 13, 16],  de: [-69, -42.8], mag: 1.7 },
    'Mirfak':      { ra: [3, 24, 20],  de: [49, 51.7], mag: 1.8 },
    'Nunki':       { ra: [18, 55, 13], de: [-26, -17.7], mag: 2.0 },
    'Peacock':     { ra: [20, 25, 35], de: [-56, -44.2], mag: 1.9 },
    'Pollux':      { ra: [7, 45, 20],  de: [28, 1.5], mag: 1.1 },
    'Procyon':     { ra: [7, 39, 19],  de: [5, 13.5], mag: 0.4 },
    'Rasalhague':  { ra: [17, 34, 54], de: [12, 33.7], mag: 2.1 },
    'Regulus':     { ra: [10, 8, 22],  de: [11, 58], mag: 1.4 },
    'Rigel':       { ra: [5, 14, 33],  de: [-8, -12.3], mag: 0.1 },
    'Rigil Kentaurus': { ra: [14, 39, 37], de: [-60, -49.8], mag: -0.3 },
    'Sabik':       { ra: [17, 10, 20], de: [-15, -43.4], mag: 2.4 },
    'Schedar':     { ra: [0, 40, 30],  de: [56, 32.4], mag: 2.2 },
    'Shaula':      { ra: [17, 33, 34], de: [-37, -6.1], mag: 1.6 },
    'Sirius':      { ra: [6, 45, 10],  de: [-16, -42.9], mag: -1.5 },
    'Spica':       { ra: [13, 25, 11], de: [-11, -9.5], mag: 1.0 },
    'Suhail':      { ra: [9, 8, 1],    de: [-43, -25.8], mag: 2.2 },
    'Vega':        { ra: [18, 36, 54], de: [38, 47], mag: 0.0 },
    "Zuben'ubi":   { ra: [14, 50, 51], de: [-16, -2.3], mag: 2.8 },
    // Not in the workbook
    'Polaris':     { ra: [2, 31, 49],  de: [89, 15.9], mag: 2.0 }
});

function starPos(star, d, serial2000) {
    const raH = star.ra[0] + star.ra[1] / 60 + star.ra[2] / 3600;   // hours
    const dec0 = star.de[0] + star.de[1] / 60;                       // degrees
    const years = serial2000 / 365;

    // Annual precession. The workbook feeds RA in hours to sin() (F80): up to 9′ of SHA off by 2026
    // (Vega), so every star takes the correct RA·15 argument here.
    const sinArg = sind(raH * 15);
    const raH2 = raH + ((3.075 + 1.336 * sinArg * Math.tan(dec0 * RAD)) * years) / 3600;
    const shaPr = mod360(360 - raH2 * 15);
    const decPr = dec0 + (20.04 * cosd(raH * 15) * years) / 3600;

    // Nutation terms (H80/I80) — the workbook uses the raw Excel date
    // serial in place of a Julian date; replicated for parity (effect < 0.3')
    const jdArg = serial2000 - 2415019;   // = E2 − 2451545
    const H = -17.3 * sind(125 - 0.05295 * jdArg) - 1.4 * sind(200 + 1.97129 * jdArg);
    const I = 9.4 * cosd(125 - 0.05295 * jdArg) + 0.7 * cosd(200 + 1.97129 * jdArg);

    // J80/K80 verbatim (including the sin(ra·tan(dec)) grouping)
    const sha = shaPr + (0.9175
        + 0.3978 * Math.sin(raH * 15 * RAD * Math.tan(dec0 * RAD)) * H
        - Math.cos(raH * 15 * RAD) * Math.tan(dec0 * RAD) * I) / 3600;
    const dec = decPr + (0.3978 * Math.cos(raH * 15 * RAD) * H + Math.sin(raH * RAD) * I) / 3600;
    return { sha: sha, dec: dec };
}

/** The bodies in the almanac's order: the sun, the moon and the planets, then the stars by name. */
export const BODIES = Object.freeze(['Sun', 'Moon', 'Venus', 'Mars', 'Jupiter', 'Saturn', ...Object.keys(STARS)]);

/**
 * GHA and declination (°) of `body` at `ms` (ms since 1970, UTC), with GHA Aries (and a star's SHA; the
 * moon's distance in Earth radii, a planet's in AU).
 * @returns {{gha: number, dec: number, ghaAries: number, sha?: number, dist?: number}}
 */
export function bodyAt(body, ms) {
  const t = new Date(ms);
  const d = (ms - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const serial2000 = dateSerial2000(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  const aries = ghaAries(d);
  let res;
  if (body === 'Sun') res = sunPos(d);
  else if (body === 'Moon') res = moonPos(d);
  else if (PLANETS[body]) res = planetPos(body, d, serial2000);
  else if (STARS[body]) {
    const sp = starPos(STARS[body], d, serial2000);
    res = { gha: mod360(sp.sha + aries), dec: sp.dec, sha: mod360(sp.sha) };
  } else throw new Error(`Unknown body: ${body}`);
  res.ghaAries = aries;
  return res;
}

export { ghaAries, gmst };
