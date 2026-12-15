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

const height = (m) => (Number.isFinite(m) && m > 0 ? m : VHF_GUIDE.antennaM);

/**
 * How far (NM) a set with its antenna `txM` m above the sea and `watts` reaches a set whose antenna is
 * `rxM` m up. Not the same both ways when the powers differ.
 */
export function vhfRangeNm(txM, rxM, watts = VHF_GUIDE.highW) {
  const horizon = VHF_GUIDE.horizonNm * (Math.sqrt(height(txM)) + Math.sqrt(height(rxM)));
  return horizon * Math.pow(vhfPower(watts) / VHF_GUIDE.highW, 0.25);
}

/**
 * How well a call is heard `distNm` away: 1 clear, falling to 0 at the edge of the reach; 0 beyond
 * (not heard at all).
 */
export function vhfSignal(distNm, txM, rxM, watts = VHF_GUIDE.highW) {
  if (!Number.isFinite(distNm) || distNm < 0) return 0;
  const reach = vhfRangeNm(txM, rxM, watts), clear = reach * VHF_GUIDE.clearTo;
  if (distNm > reach) return 0;
  if (distNm <= clear) return 1;
  return Math.max(0.01, (reach - distNm) / (reach - clear));
}
