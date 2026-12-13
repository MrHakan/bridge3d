/* ==========================================================================
   Bridge 3D — the Mediterranean's coastal services (no DOM)
   --------------------------------------------------------------------------
   Who keeps the watch where she is in the basin (js/areas/med.js): the
   NAVTEX service (its warnings' numbers, the forecast's issuer, the MRCC and
   whom sightings go to), the VHF DSC coast station and the fishing vessel a
   distress drill sends. A position's service is that of its nearest NAVTEX
   station in range that has one (js/gmdss/navtex.js: the stations'
   `service`).

   NAVTEX stations: the ITU list of NAVTEX stations (2021; 518 kHz, English).
   VHF DSC coast stations, their MMSIs, remote sites and MRCCs: the GMDSS
   Master Plan (GMDSS.1/Circ.22, annex 2, sea area A1). The warnings'
   headings and the forecasts' wording are this simulator's, in each
   service's manner.
   ========================================================================== */

/**
 * Each service: the MRCC, the coastal warnings' heading (`issuer(n, yy)`), the forecast's issuer, whom
 * sightings go to, the far warning always in force (its waters and the corners of its area), and the
 * casualty of the DSC drill (names, MID, call sign prefix, persons on board).
 */
export const MED_SERVICES = Object.freeze({
  valencia: {
    mrcc: 'MRCC VALENCIA', issuer: (n, yy) => `NR-${n}/20${yy}`, forecast: 'STATE MET AGENCY OF SPAIN. WEATHER FORECAST',
    report: 'VALENCIA RADIO', far: ['BALEARIC SEA', [39 + 10 / 60, 1 + 20 / 60], [39 + 20 / 60, 1.5]],
    casualty: 'esp'
  },
  france: {
    mrcc: 'MRCC LA GARDE', issuer: (n, yy) => `MEDIT AVURNAV ${n}/${yy}`, forecast: 'METEO-FRANCE. COASTAL WATERS FORECAST',
    report: 'CROSS LA GARDE', far: ['GOLFE DU LION', [42 + 50 / 60, 4 + 20 / 60], [43, 4.5]],
    casualty: 'fra'
  },
  italy: {
    mrcc: 'IMRCC ROMA', issuer: (n, yy) => `NAVTEX ITALIA ${n}/${yy}`, forecast: 'ITALIAN AIR FORCE MET SERVICE. WEATHER FORECAST',
    report: 'MRCC ROMA', far: ['TYRRHENIAN SEA', [40 + 10 / 60, 12 + 20 / 60], [40 + 20 / 60, 12.5]],
    casualty: 'ita'
  },
  malta: {
    mrcc: 'RCC MALTA', issuer: (n, yy) => `MALTA NAV WARNING ${n}/${yy}`, forecast: 'MALTA MET OFFICE. WEATHER FORECAST',
    report: 'VALLETTA VTS', far: ['MALTA CHANNEL', [36 + 25 / 60, 14 + 40 / 60], [36.5, 14 + 50 / 60]],
    casualty: 'mlt'
  },
  greece: {
    mrcc: 'JRCC PIRAEUS', issuer: (n, yy) => `HNHS NAVTEX ${n}/${yy}`, forecast: 'HELLENIC NATIONAL METEOROLOGICAL SERVICE. WEATHER FORECAST',
    report: 'JRCC PIRAEUS', far: ['CENTRAL AEGEAN', [37 + 50 / 60, 25 + 20 / 60], [38, 25.5]],
    casualty: 'gre'
  },
  croatia: {
    mrcc: 'MRCC RIJEKA', issuer: (n, yy) => `SPLIT NAVTEX ${n}/${yy}`, forecast: 'METEOROLOGICAL SERVICE OF CROATIA. WEATHER FORECAST',
    report: 'MRCC RIJEKA', far: ['CENTRAL ADRIATIC', [43 + 10 / 60, 15 + 20 / 60], [43 + 20 / 60, 15.5]],
    casualty: 'ita'
  },
  cyprus: {
    mrcc: 'JRCC LARNACA', issuer: (n, yy) => `CYPRUS NAV WARNING ${n}/${yy}`, forecast: 'CYPRUS DEPARTMENT OF METEOROLOGY. WEATHER FORECAST',
    report: 'CYPRUS RADIO', far: ['SOUTH OF CYPRUS', [34 + 10 / 60, 33 + 20 / 60], [34 + 20 / 60, 33.5]],
    casualty: 'cyp'
  },
  egypt: {
    mrcc: 'MRCC CAIRO', issuer: (n, yy) => `EGYPTIAN NAV WARNING ${n}/${yy}`, forecast: 'EGYPTIAN METEOROLOGICAL AUTHORITY. WEATHER FORECAST',
    report: 'PORT SAID VTS', far: ['OFF DAMIETTA', [31 + 40 / 60, 31 + 20 / 60], [31 + 50 / 60, 31.5]],
    casualty: 'egy'
  },
  israel: {
    mrcc: 'RCC HAIFA', issuer: (n, yy) => `HAIFA NAV WARNING ${n}/${yy}`, forecast: 'ISRAEL METEOROLOGICAL SERVICE. WEATHER FORECAST',
    report: 'HAIFA RADIO', far: ['OFF HAIFA', [32 + 40 / 60, 34 + 20 / 60], [32 + 50 / 60, 34.5]],
    casualty: 'egy'
  }
});

/**
 * VHF DSC coast stations round the basin: name, MMSI, MRCC and the remote sites that keep the watch
 * (lat, lon). Where a service has none listed (Egypt's, Israel's), she calls the MRCC by other means.
 */
export const MED_COAST = Object.freeze([
  { name: 'TARIFA TRAFFIC', mmsi: '002240994', mrcc: 'MRCC TARIFA', service: 'spain', sites: [[36.0167, -5.5833]] },
  {
    name: 'VALENCIA RADIO', mmsi: '002241024', mrcc: 'MRCC VALENCIA', service: 'valencia',
    sites: [[38.72, 0.1611], [38.3275, -0.7], [37.5811, -0.9647], [39.87, -0.3242], [39.7367, 2.7142], [38.9092, 1.2742], [39.9861, 4.1139]]
  },
  { name: 'CROSS LA GARDE', mmsi: '002275400', mrcc: 'MRCC LA GARDE', service: 'france', sites: [[43.1987, 5.2308], [42.4833, 2.95]] },
  {
    name: 'ROMA RADIO', mmsi: '002470001', mrcc: 'IMRCC ROMA', service: 'italy',
    sites: [[42.0833, 11.85], [41.75, 12.7], [41.25, 13.6], [42.3833, 11.1667], [43.4208, 9.8972], [43.4833, 10.35], [44.3167, 9.3], [43.8667, 7.7167]]
  },
  { name: 'MALTA RADIO', mmsi: '002150100', mrcc: 'RCC MALTA', service: 'malta', sites: [[35.855, 14.4883], [35.8833, 14.35]] },
  { name: 'OLYMPIA RADIO', mmsi: '002371000', mrcc: 'JRCC PIRAEUS', service: 'greece', sites: [[38.0167, 23.8333], [38.0, 23.3333], [35.3, 23.6167]] },
  { name: 'CYPRUS RADIO', mmsi: '002091000', mrcc: 'JRCC LARNACA', service: 'cyprus', sites: [[34.6507, 32.6907], [34.9375, 32.8563], [34.919, 33.1887]] },
  { name: 'ISTANBUL RADIO', mmsi: '002711000', mrcc: 'MRCC ANKARA', service: 'turkey', sites: [[41.1175, 28.9411]] },
  { name: 'CANAKKALE RADIO', mmsi: '002714000', mrcc: 'MRCC ANKARA', service: 'turkey', sites: [[40.1333, 26.4]] }
].map(Object.freeze));

/** The fishing vessels of the DSC drill by service (names, MID, call sign prefix, persons on board). */
export const MED_CASUALTY = Object.freeze({
  fra: { names: ['LOU PESCADOU', 'NOTRE DAME DE LA GARDE', 'SAINT PIERRE', 'LE MISTRAL'], mid: '227', call: 'FG', pob: [3, 6] },
  ita: { names: ['SAN FRANCESCO', 'MARIA SANTISSIMA', 'NUOVA ALBA', 'STELLA MARIS'], mid: '247', call: 'IU', pob: [3, 7] },
  mlt: { names: ['SAN PAWL', 'MADONNA TAL-BAHAR', 'IL-LUZZU', 'STELLA MARIS II'], mid: '215', call: '9H', pob: [3, 6] },
  gre: { names: ['AGIOS NIKOLAOS', 'PANAGIA', 'AGIA EIRINI', 'KAPETAN GIORGIS'], mid: '237', call: 'SV', pob: [3, 6] },
  cyp: { names: ['AGIOS GEORGIOS', 'ELENI', 'THALASSA', 'KYRENIA STAR'], mid: '209', call: '5B', pob: [3, 6] },
  egy: { names: ['EL SALAM', 'NOUR EL BAHR', 'AL AMAL', 'ABU QIR'], mid: '622', call: 'SU', pob: [4, 9] }
});

/** A service's MRCC (Turkey's and Spain's are the straits' regions', js/gmdss/navtex.js). */
export const medMrcc = (key) => MED_SERVICES[key]?.mrcc ?? (key === 'spain' ? 'MRCC TARIFA' : 'MRCC ANKARA');

/** The basin's waters by name, at a point in each (lat, lon): a position is in the nearest's. */
const WATERS = Object.freeze([
  ['STRAIT OF GIBRALTAR', 35.95, -5.5], ['ALBORAN SEA', 36.0, -3.5], ['BALEARIC SEA', 40.0, 2.0],
  ['GOLFE DU LION', 42.8, 4.5], ['LIGURIAN SEA', 43.6, 8.6], ['TYRRHENIAN SEA', 40.0, 12.0],
  ['STRAIT OF SICILY', 37.2, 11.8], ['MALTA CHANNEL', 36.4, 14.6], ['IONIAN SEA', 37.5, 18.5],
  ['ADRIATIC SEA', 42.5, 16.0], ['AEGEAN SEA', 38.6, 25.0], ['SEA OF CRETE', 36.0, 25.0],
  ['APPROACHES TO CANAKKALE STRAIT', 39.9, 25.9], ['LIBYAN SEA', 34.0, 22.0], ['LEVANTINE SEA', 34.0, 30.0],
  ['APPROACHES TO PORT SAID', 31.6, 32.3], ['ALGERIAN SEA', 37.5, 5.0]
]);

const RAD = Math.PI / 180;
/** Distance (NM) between two { lat, lon } (or [lat, lon]) on the plane of their mean latitude. */
export const medDistNm = (a, b) => {
  const [la, lo] = Array.isArray(a) ? a : [a.lat, a.lon], [lb, ob] = Array.isArray(b) ? b : [b.lat, b.lon];
  return Math.hypot((lb - la) * 60, (ob - lo) * 60 * Math.cos(((la + lb) / 2) * RAD));
};

/** The waters a position in the basin is in, as warnings name them. */
export function medWaters(lat, lon) {
  let best = WATERS[0], d = Infinity;
  for (const w of WATERS) {
    const x = medDistNm([lat, lon], [w[1], w[2]]);
    if (x < d) { d = x; best = w; }
  }
  return best[0];
}

/** The nearest site of the coast stations in `list` (null when it is empty). */
function nearestSite(lat, lon, list) {
  let best = null;
  for (const c of list) {
    for (const s of c.sites) {
      const d = medDistNm([lat, lon], s);
      if (!best || d < best.d) best = { c, s, d };
    }
  }
  return best;
}
const stationAt = ({ c, s }) => ({ name: c.name, mmsi: c.mmsi, mrcc: c.mrcc, service: c.service, lat: s[0], lon: s[1], sites: c.sites });

/**
 * Who keeps the watch at a position in the basin whose NAVTEX service is `service`: a VHF DSC coast
 * station with a site within twice VHF range (`rangeNm`) keeps it, with its MRCC and its state's fishing
 * vessels (off Marseille CROSS La Garde, though La Maddalena's NAVTEX serves there); farther out, the
 * NAVTEX service's MRCC, and its coast station (the nearest where it has none) as the one she may come
 * into range of. `cs` has its nearest site as its position.
 */
export function medWatch(lat, lon, service, rangeNm = 35) {
  const near = nearestSite(lat, lon, MED_COAST);
  if (near && near.d <= 2 * rangeNm) return { service: near.c.service, mrcc: near.c.mrcc, cs: stationAt(near) };
  const own = nearestSite(lat, lon, MED_COAST.filter((c) => c.service === service)) ?? near;
  return { service, mrcc: medMrcc(service), cs: own ? stationAt(own) : null };
}
