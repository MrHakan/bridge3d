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
    mrcc: 'RCC CAIRO', issuer: (n, yy) => `EGYPTIAN NAV WARNING ${n}/${yy}`, forecast: 'EGYPTIAN METEOROLOGICAL AUTHORITY. WEATHER FORECAST',
    report: 'PORT SAID VTS', far: ['OFF DAMIETTA', [31 + 40 / 60, 31 + 20 / 60], [31 + 50 / 60, 31.5]],
    casualty: 'egy'
  },
  algeria: {
    mrcc: 'CNOSS ALGER', issuer: (n, yy) => `ALGERIAN NAV WARNING ${n}/${yy}`, forecast: 'OFFICE NATIONAL DE LA METEOROLOGIE. WEATHER FORECAST',
    report: 'ALGER RADIO', far: ['OFF ALGER', [37 + 10 / 60, 3 + 20 / 60], [37 + 20 / 60, 3.5]],
    casualty: 'alg'
  },
  israel: {
    mrcc: 'RCC HAIFA', issuer: (n, yy) => `HAIFA NAV WARNING ${n}/${yy}`, forecast: 'ISRAEL METEOROLOGICAL SERVICE. WEATHER FORECAST',
    report: 'HAIFA RADIO', far: ['OFF HAIFA', [32 + 40 / 60, 34 + 20 / 60], [32 + 50 / 60, 34.5]],
    casualty: 'egy'
  }
});

/** Degrees and minutes as degrees (the Master Plan's 36°59'.21N is d(36, 59.21)); west negative (-d(0, 42) for 0°42'W). */
const d = (deg, min = 0) => (deg < 0 ? -1 : 1) * (Math.abs(deg) + min / 60);

/**
 * VHF DSC coast stations round the basin (sea area A1): name, MMSI, service and the remote sites that keep
 * the watch, each [lat, lon, range NM, RCC, the site's own name where it calls as one]. From the GMDSS
 * Master Plan (GMDSS.1/Circ.22, 2018, annex 2), its listed sites and ranges; Turkey's "50-70" NM taken as
 * 50. The states with no NAVTEX service here (Lebanon, Montenegro, Slovenia, Syria) and the sites on the
 * Atlantic, in the Black Sea and on the Suez Canal are left out. Capo dell'Armi's latitude is the
 * headland's (37°57'N; the circular prints 36°57'N, at sea).
 */
export const MED_COAST = Object.freeze([
  {
    name: 'TARIFA RADIO', mmsi: '002241026', service: 'spain', sites: [
      [d(36, 7.3), d(-5, 45.48), 47, 'MRCC TARIFA', 'TARIFA RADIO'], [d(36, 29.13), d(-5, 12.23), 75, 'MRCC TARIFA', 'MALAGA RADIO'],
      [d(36, 49.3), d(-3, 24.01), 75, 'MRCC ALMERIA', 'MOTRIL RADIO']
    ]
  },
  {
    name: 'VALENCIA RADIO', mmsi: '002241024', service: 'valencia', sites: [
      [d(36, 59.21), d(-2, 22.59), 74, 'MRCC ALMERIA', 'CABO DE GATA RADIO'], [d(35, 17.48), d(-2, 55.58), 35, 'MRCC ALMERIA', 'MELILLA RADIO'],
      [d(37, 29.25), d(-1, 33.48), 55, 'MRSC CARTAGENA', 'CARTAGENA RADIO'], [d(38, 19.39), -d(0, 42), 35, 'MRCC VALENCIA', 'ALICANTE RADIO'],
      [d(38, 39.08), d(0, 16.2), 75, 'MRCC VALENCIA', 'CABO DE LA NAO RADIO'], [d(40, 5.12), d(0, 1.58), 57, 'MRCC CASTELLON', 'CASTELLON RADIO'],
      [d(41, 15), d(1, 3.27), 68, 'MRSC TARRAGONA', 'TARRAGONA RADIO'], [d(41, 25.06), d(2, 6.55), 51, 'MRCC BARCELONA', 'BARCELONA RADIO'],
      [d(41, 56.56), d(3, 12.33), 38, 'MRCC BARCELONA', 'BEGUR RADIO'], [d(42, 18.08), d(3, 15.01), 45, 'MRCC BARCELONA', 'CADAQUES RADIO'],
      [d(39, 44.16), d(2, 43.05), 66, 'MRCC PALMA', 'PALMA RADIO'], [d(38, 55.01), d(1, 16.43), 40, 'MRCC PALMA', 'IBIZA RADIO'],
      [d(39, 59.08), d(4, 6.51), 41, 'MRCC PALMA', 'MENORCA RADIO']
    ]
  },
  {
    name: 'CROSS LA GARDE', mmsi: '002275400', service: 'france', sites: [
      [d(42, 29), d(2, 57), 79, 'MRCC LA GARDE'], [d(43, 29), d(4, 8), 15, 'MRCC LA GARDE'], [d(43, 11.92), d(5, 13.85), 21, 'MRCC LA GARDE'],
      [d(43, 10), d(6, 10), 60, 'MRCC LA GARDE'], [d(43, 28), d(6, 54), 52, 'MRCC LA GARDE']
    ]
  },
  {
    name: 'MRSC CORSE', mmsi: '002275420', service: 'france', sites: [
      [d(42, 58.15), d(9, 22.79), 54, 'MRCC LA GARDE'], [d(42, 41.67), d(9, 23.98), 70, 'MRCC LA GARDE'], [d(42, 14.28), d(8, 37.3), 58, 'MRCC LA GARDE'],
      [d(41, 57.22), d(8, 41.98), 63, 'MRCC LA GARDE'], [d(41, 30.9), d(8, 58.68), 48, 'MRCC LA GARDE'], [d(41, 44.3), d(9, 23.26), 45, 'MRCC LA GARDE']
    ]
  },
  {
    name: 'ROMA RADIO', mmsi: '002470001', service: 'italy', sites: [
      [d(45, 40), d(13, 47), 53, 'MRSC TRIESTE'], [d(45, 15), d(11, 40), 58, 'MRSC VENEZIA'], [d(44, 24), d(12, 12), 20, 'MRSC RAVENNA'],
      [d(43, 36), d(13, 31), 39, 'MRSC ANCONA'], [d(43, 33), d(13, 26), 64, 'MRSC ANCONA'], [d(42, 58), d(13, 52), 39, 'MRSC ANCONA'],
      [d(42, 33), d(14, 5), 44, 'MRSC ANCONA'], [d(41, 8), d(9, 32), 24, 'MRSC CAGLIARI'], [d(41, 6), d(9, 30), 57, 'MRSC CAGLIARI'],
      [d(40, 51), d(9, 10), 70, 'MRSC CAGLIARI'], [d(40, 44), d(8, 40), 70, 'MRSC CAGLIARI'], [d(39, 22), d(8, 34), 70, 'MRSC CAGLIARI'],
      [d(39, 13), d(9, 14), 22, 'MRSC CAGLIARI'], [d(39, 22), d(9, 17), 70, 'MRSC CAGLIARI'], [d(40, 9), d(8, 37), 70, 'MRSC CAGLIARI'],
      [d(40, 15), d(9, 35), 70, 'MRSC CAGLIARI'], [d(42, 5), d(11, 51), 52, 'IMRCC ROMA'], [d(41, 45), d(12, 42), 70, 'IMRCC ROMA'],
      [d(41, 15), d(13, 36), 30, 'IMRCC ROMA'], [d(42, 23), d(11, 10), 70, 'MRSC LIVORNO'], [d(43, 25.25), d(9, 53.83), 47, 'MRSC LIVORNO'],
      [d(43, 29), d(10, 21), 51, 'MRSC LIVORNO'], [d(44, 19), d(9, 18), 38, 'MRSC GENOVA'], [d(44, 25), d(8, 56), 53, 'MRSC GENOVA'],
      [d(43, 52), d(7, 43), 70, 'MRSC GENOVA']
    ]
  },
  {
    name: 'PALERMO RADIO', mmsi: '002470002', service: 'italy', sites: [
      [d(42, 4), d(14, 39), 52, 'MRSC ANCONA'], [d(40, 52), d(17, 17), 54, 'MRSC BARI'], [d(40, 26), d(17, 25), 35, 'MRSC BARI'],
      [d(39, 52), d(18, 20), 39, 'MRSC BARI'], [d(41, 49), d(15, 59), 70, 'MRSC BARI'], [d(39, 1), d(17, 9), 37, 'MRSC REGGIO CALABRIA'],
      [d(38, 26.83), d(16, 34.68), 26, 'MRSC REGGIO CALABRIA'], [d(37, 57.35), d(15, 40.82), 30, 'MRSC REGGIO CALABRIA'],
      [d(40, 2), d(15, 42), 70, 'MRSC NAPOLI'], [d(40, 0), d(16, 35), 55, 'MRSC BARI'], [d(39, 0), d(16, 13), 70, 'MRSC REGGIO CALABRIA'],
      [d(38, 42), d(13, 10), 43, 'MRSC PALERMO'], [d(38, 2.14), d(12, 35.45), 70, 'MRSC PALERMO'], [d(36, 46), d(12, 1), 70, 'MRSC PALERMO'],
      [d(35, 31), d(12, 33), 27, 'MRSC PALERMO'], [d(37, 31), d(13, 7), 54, 'MRSC PALERMO'], [d(37, 4), d(14, 14), 25, 'MRSC CATANIA'],
      [d(38, 9), d(13, 21), 68, 'MRSC PALERMO'], [d(38, 1), d(13, 57), 55, 'MRSC PALERMO'], [d(37, 5), d(15, 12), 42, 'MRSC CATANIA'],
      [d(37, 16), d(15, 12), 32, 'MRSC CATANIA'], [d(38, 16), d(15, 37), 33, 'MRSC REGGIO CALABRIA'], [d(37, 6), d(14, 49), 70, 'MRSC CATANIA'],
      [d(40, 33), d(14, 15), 50, 'MRSC NAPOLI'], [d(40, 48), d(14, 11), 36, 'MRSC NAPOLI'], [d(40, 17), d(15, 2), 69, 'MRSC NAPOLI']
    ]
  },
  { name: 'MALTA RADIO', mmsi: '002150100', service: 'malta', sites: [[d(35, 51.3), d(14, 29.3), 50, 'RCC MALTA']] },
  {
    name: 'SPLIT RADIO', mmsi: '002380100', service: 'croatia', sites: [
      [d(43, 30), d(16, 28), 70, 'MRCC RIJEKA'], [d(45, 29.4), d(13, 29.5), 30, 'MRCC RIJEKA'], [d(45, 17), d(14, 12), 90, 'MRCC RIJEKA'],
      [d(44, 46), d(14, 47), 50, 'MRCC RIJEKA'], [d(44, 31), d(14, 18.2), 50, 'MRCC RIJEKA'], [d(44, 15.6), d(15, 47.4), 80, 'MRCC RIJEKA'],
      [d(44, 4.3), d(15, 9.8), 40, 'MRCC RIJEKA'], [d(43, 34), d(16, 13), 80, 'MRCC RIJEKA'], [d(43, 17), d(16, 37), 50, 'MRCC RIJEKA'],
      [d(43, 1.5), d(16, 7), 70, 'MRCC RIJEKA'], [d(42, 54), d(17, 29), 70, 'MRCC RIJEKA'], [d(42, 39.01), d(18, 6.64), 50, 'MRCC RIJEKA'],
      [d(42, 45.1), d(16, 51.9), 40, 'MRCC RIJEKA']
    ]
  },
  {
    name: 'OLYMPIA RADIO', mmsi: '002371000', service: 'greece', sites: [
      [d(38, 0), d(23, 20), 98], [d(37, 30), d(23, 27), 73], [d(40, 47), d(24, 43), 90], [d(40, 25), d(22, 31), 41], [d(36, 25), d(25, 26), 66],
      [d(38, 23), d(26, 3), 78], [d(38, 8), d(20, 40), 107], [d(39, 45), d(19, 52), 82], [d(36, 9), d(22, 59), 52], [d(39, 52), d(25, 4), 59],
      [d(35, 12), d(26, 6), 75], [d(39, 4), d(26, 21), 84], [d(38, 10), d(23, 44), 98], [d(36, 56), d(21, 52), 83], [d(39, 22), d(22, 57), 104],
      [d(36, 16), d(27, 56), 78], [d(37, 27), d(24, 56), 57], [d(35, 17), d(24, 53), 87], [d(37, 18), d(26, 32), 46], [d(35, 18), d(23, 37), 84],
      [d(40, 23), d(23, 28), 68], [d(35, 0), d(25, 12), 84], [d(36, 36), d(28, 26), 59], [d(35, 28), d(27, 10), 66], [d(35, 19), d(25, 44), 65],
      [d(38, 52), d(22, 53), 60], [d(38, 50), d(24, 30), 68], [d(37, 56), d(24, 46), 55], [d(36, 41), d(24, 23), 78]
    ].map(([lat, lon, r]) => [lat, lon, r, 'JRCC PIRAEUS'])
  },
  {
    name: 'CYPRUS RADIO', mmsi: '002091000', service: 'cyprus', sites: [
      [d(35, 0.36), d(34, 1.82), 100, 'JRCC LARNACA'], [d(34, 45.51), d(33, 14.95), 100, 'JRCC LARNACA'],
      [d(34, 57.86), d(32, 22.53), 100, 'JRCC LARNACA'], [d(34, 56.47), d(32, 53.72), 150, 'JRCC LARNACA']
    ]
  },
  {
    name: 'ALEXANDRIA RADIO', mmsi: '006221111', service: 'egypt', sites: [
      [d(31, 12), d(29, 54), 23], [d(31, 21), d(27, 14), 23], [d(31, 7), d(27, 49), 25], [d(31, 2), d(28, 26), 28],
      [d(30, 51), d(28, 56), 25], [d(31, 1), d(29, 38), 25], [d(31, 27), d(30, 22), 27], [d(31, 33), d(31, 5), 27]
    ].map(([lat, lon, r]) => [lat, lon, r, 'RCC CAIRO'])
  },
  {
    name: 'PORT SAID RADIO', mmsi: '006221113', service: 'egypt', sites: [
      [d(31, 15), d(32, 19), 21], [d(31, 30), d(31, 50), 27], [d(31, 1), d(33, 0), 27], [d(31, 7), d(33, 48), 27]
    ].map(([lat, lon, r]) => [lat, lon, r, 'RCC CAIRO'])
  },
  { name: 'RCC HAIFA', mmsi: '004280001', service: 'israel', sites: [[d(32, 48.01), d(35, 0), 64, 'RCC HAIFA']] },
  { name: 'RCC HAIFA', mmsi: '004280002', service: 'israel', sites: [[d(31, 28.01), d(34, 38), 30, 'RCC HAIFA']] },
  {
    name: 'ISTANBUL RADIO', mmsi: '002711000', service: 'turkey', sites: [
      [d(40, 41.19), d(27, 10.41)], [d(40, 21.11), d(27, 53.41)], [d(39, 18.29), d(26, 41.26)], [d(39, 58.02), d(26, 38.1)], [d(38, 33), d(26, 30)]
    ].map(([lat, lon]) => [lat, lon, 50, 'MRCC ANKARA'])
  },
  {
    name: 'ANTALYA RADIO', mmsi: '002713000', service: 'turkey', sites: [
      [d(37, 31.43), d(27, 15.31)], [d(37, 4.06), d(27, 26.37)], [d(37, 2.21), d(27, 57.19)], [d(36, 45.26), d(28, 13)], [d(36, 50.15), d(27, 5.45)],
      [d(36, 15.13), d(29, 27.28)], [d(36, 43), d(30, 29)], [d(36, 4.54), d(32, 49.47)], [d(36, 31.11), d(36, 15.2)]
    ].map(([lat, lon]) => [lat, lon, 50, 'MRCC ANKARA'])
  },
  {
    // Algeria's stations, each its own MMSI; Ténès, Ghazaouet, Béjaïa and Skikda keep the watch 08-18 only (not here).
    name: 'ALGER RADIO', mmsi: '006052110', service: 'algeria', sites: [[d(36, 44), d(3, 10), 50, 'CNOSS ALGER']]
  },
  { name: 'DELLYS RADIO', mmsi: '006054112', service: 'algeria', sites: [[d(36, 55), d(3, 53), 50, 'CNOSS ALGER']] },
  { name: 'CHERCHELL RADIO', mmsi: '006052111', service: 'algeria', sites: [[d(36, 36), d(2, 12), 50, 'CNOSS ALGER']] },
  { name: 'ORAN RADIO', mmsi: '006054117', service: 'algeria', sites: [[d(35, 42), -d(0, 38), 50, 'MRCC ORAN']] },
  { name: 'MOSTAGANEM RADIO', mmsi: '006054118', service: 'algeria', sites: [[d(35, 56), d(0, 6), 50, 'MRCC ORAN']] },
  { name: 'ANNABA RADIO', mmsi: '006053814', service: 'algeria', sites: [[d(36, 54), d(7, 45), 50, 'MRCC JIJEL']] }
].map((c) => Object.freeze({ ...c, sites: Object.freeze(c.sites.map(Object.freeze)) })));

/** The fishing vessels of the DSC drill by service (names, MID, call sign prefix, persons on board). */
export const MED_CASUALTY = Object.freeze({
  fra: { names: ['LOU PESCADOU', 'NOTRE DAME DE LA GARDE', 'SAINT PIERRE', 'LE MISTRAL'], mid: '227', call: 'FG', pob: [3, 6] },
  ita: { names: ['SAN FRANCESCO', 'MARIA SANTISSIMA', 'NUOVA ALBA', 'STELLA MARIS'], mid: '247', call: 'IU', pob: [3, 7] },
  mlt: { names: ['SAN PAWL', 'MADONNA TAL-BAHAR', 'IL-LUZZU', 'STELLA MARIS II'], mid: '215', call: '9H', pob: [3, 6] },
  gre: { names: ['AGIOS NIKOLAOS', 'PANAGIA', 'AGIA EIRINI', 'KAPETAN GIORGIS'], mid: '237', call: 'SV', pob: [3, 6] },
  cyp: { names: ['AGIOS GEORGIOS', 'ELENI', 'THALASSA', 'KYRENIA STAR'], mid: '209', call: '5B', pob: [3, 6] },
  egy: { names: ['EL SALAM', 'NOUR EL BAHR', 'AL AMAL', 'ABU QIR'], mid: '622', call: 'SU', pob: [4, 9] },
  alg: { names: ['EL BAHDJA', 'SIDI FREDJ', 'NADJMA', 'RAIS HAMIDOU'], mid: '605', call: '7T', pob: [4, 8] }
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

/**
 * The nearest site, of the coast stations in `list`, whose VHF reaches (lat, lon): within its listed
 * range (null when none does).
 */
function siteInReach(lat, lon, list = MED_COAST) {
  let best = null;
  for (const c of list) {
    for (const s of c.sites) {
      const d = medDistNm([lat, lon], s);
      if (d <= s[2] && (!best || d < best.d)) best = { c, s, d };
    }
  }
  return best;
}
const stationAt = ({ c, s }) => ({ name: s[4] ?? c.name, mmsi: c.mmsi, mrcc: s[3] ?? medMrcc(c.service), service: c.service, lat: s[0], lon: s[1], sites: c.sites });

/** True when a site of the coast station `cs` reaches (lat, lon) by VHF (its listed range). */
export const medReaches = (cs, lat, lon) => !!cs?.sites?.some((s) => medDistNm([lat, lon], s) <= s[2]);

/**
 * Who keeps the watch at a position in the basin whose NAVTEX service is `service`: the VHF DSC coast
 * station with the nearest site that reaches her, with that site's RCC and its state's fishing vessels
 * (off Marseille CROSS La Garde, though La Maddalena's NAVTEX serves there); out of every station's
 * reach (off Port Said, some 30 NM out), none: the NAVTEX service's MRCC, by other means. `cs` has
 * the site as its position and its name where the site calls as one (Spain's).
 */
export function medWatch(lat, lon, service) {
  const near = siteInReach(lat, lon);
  if (near) { const cs = stationAt(near); return { service: near.c.service, mrcc: cs.mrcc, cs }; }
  return { service, mrcc: medMrcc(service), cs: null };
}
