/* ==========================================================================
   Bridge 3D — how far a ship's VHF carries
   --------------------------------------------------------------------------
   VHF goes about as far as the two antennas see each other over the curve
   of the sea, a little beyond the optical horizon: the radio horizon of
   each, 4.12 √h km in a standard atmosphere (k = 4/3), is 2.22 √h NM. A
   taller ship carries her antennas higher, so a big ship is heard further
   and hears further (her antennas are at the top of her mast: her air
   draught). The set's power sets how much of that it uses: over the sea the
   signal falls with the fourth power of the distance (the direct wave and
   the one off the water), so the reach goes with the fourth root of the
   power: 25 W uses all of it, 1 W some 45 %. A call is clear to 60 % of the
   reach, then the noise rises to its edge; beyond, nothing.
   The weather (`vhfAir`): rain and fog hardly dim a 156 MHz wave, but rain
   striking an antenna charges it (precipitation static), a hiss and
   crackle that bury a weak call sooner; a rough sea hides a low antenna in
   the troughs and rolls every mast, so a call fades and swells; under the
   temperature inversion that brings sea fog the wave bends a little further
   round the curve of the sea (super-refraction).
   No DOM: the sets (js/gmdss/dsc.js) and the voice (js/net/voice.js) ask here.
   ========================================================================== */

export const VHF_GUIDE = Object.freeze({
  horizonNm: 2.22,  // radio horizon, NM per √m of antenna height (4.12 √h km, k = 4/3)
  highW: 25,        // a ship station's VHF set: 25 W, switchable to 1 W (ITU-R M.493, SOLAS ships)
  lowW: 1,
  clearTo: 0.6,     // clear to 60 % of the reach, then noisier to its edge (this simulator's)
  antennaM: 20      // a call that does not say how high the caller's antenna is (this simulator's)
});

/** The set's powers (W), high first. */
export const VHF_POWERS = Object.freeze([VHF_GUIDE.highW, VHF_GUIDE.lowW]);

/** A power the set has: 1 W for anything under 25 W, else (and when none is given) 25 W. */
export const vhfPower = (w) => (w != null && Number(w) < VHF_GUIDE.highW ? VHF_GUIDE.lowW : VHF_GUIDE.highW);

/** The weather on the air, by the run's ids (js/sim.js SEA_STATES, PRECIP, VISIBILITY). This simulator's guide. */
export const VHF_WEATHER = Object.freeze({
  // Half the waves' height (m): what an antenna loses in the troughs (Douglas: calm under 0.5 m,
  // moderate 1.25–2.5 m, rough 2.5–4 m, very rough 4–6 m, high 6–9 m). It tells on a low antenna,
  // hardly on a ship's mast.
  waveM: Object.freeze({ calm: 0.1, moderate: 0.9, rough: 1.6, 'very-rough': 2.5, high: 4.5 }),
  // The roll: how far a call fades and swells (0 none, 1 in and out), and its period (s).
  fade: Object.freeze({ calm: 0, moderate: 0.15, rough: 0.35, 'very-rough': 0.5, high: 0.7 }),
  rollS: 9,
  // Precipitation static: the reach it leaves, the hiss it adds (0–1), and crackles per second heard.
  rainReach: Object.freeze({ none: 1, rain: 0.94, heavy: 0.85 }),
  rainHiss: Object.freeze({ none: 0, rain: 0.05, heavy: 0.14 }),
  crackle: Object.freeze({ none: 1 / 45, rain: 1 / 15, heavy: 1 / 5 }),
  // Super-refraction under an inversion (the sea fog or haze it brings): the reach it gives.
  inversion: Object.freeze({ fog: 1.08, haze: 1.04 })
});

/**
 * The air in this weather: `sea`, `precip`, `visibility` (the run's ids), `foggy` (a fog bank that has
 * closed in). What the reach (`waveM`, `reach`) and the loudspeaker (`hiss`, `crackle`, `fade`) make of it.
 */
export function vhfAir({ sea = 'calm', precip = 'none', visibility = 'clear', foggy = false } = {}) {
  const w = VHF_WEATHER;
  const vis = visibility === 'bank' ? (foggy ? 'fog' : 'clear') : visibility;
  return {
    waveM: w.waveM[sea] ?? 0, fade: w.fade[sea] ?? 0,
    reach: (w.rainReach[precip] ?? 1) * (w.inversion[vis] ?? 1),
    hiss: w.rainHiss[precip] ?? 0, crackle: w.crackle[precip] ?? w.crackle.none
  };
}

const height = (m) => (Number.isFinite(m) && m > 0 ? m : VHF_GUIDE.antennaM);

/**
 * How far (NM) a set with its antenna `txM` m above the sea and `watts` reaches a set whose antenna is
 * `rxM` m up, in the weather's `air` (`vhfAir`; none: a standard atmosphere and a flat sea). Not the
 * same both ways when the powers differ.
 */
export function vhfRangeNm(txM, rxM, watts = VHF_GUIDE.highW, air = null) {
  const up = (m) => Math.max(1, height(m) - (air?.waveM ?? 0));
  const horizon = VHF_GUIDE.horizonNm * (Math.sqrt(up(txM)) + Math.sqrt(up(rxM)));
  return horizon * Math.pow(vhfPower(watts) / VHF_GUIDE.highW, 0.25) * (air?.reach ?? 1);
}

/**
 * How well a call is heard `distNm` away: 1 clear, falling to 0 at the edge of the reach; 0 beyond
 * (not heard at all).
 */
export function vhfSignal(distNm, txM, rxM, watts = VHF_GUIDE.highW, air = null) {
  if (!Number.isFinite(distNm) || distNm < 0) return 0;
  const reach = vhfRangeNm(txM, rxM, watts, air), clear = reach * VHF_GUIDE.clearTo;
  if (distNm > reach) return 0;
  if (distNm <= clear) return 1;
  return Math.max(0.01, (reach - distNm) / (reach - clear));
}
