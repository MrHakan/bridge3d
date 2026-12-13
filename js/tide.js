/* ── Tide ───────────────────────────────────────────────────────────────
   The exercise's tide for an area with one (the Dover Strait): a height of
   tide and a tidal stream, both semi-diurnal and set by the time from high
   water at the standard port. An exercise model, not a prediction: a single
   12 h 25 min constituent between the port's mean springs and neaps levels,
   and a stream that peaks each way at a fixed time from HW. Real predictions
   need harmonic constants; the figures here are the published means.

   Height: depths are to chart datum (LAT), so the water over the seabed is
   the charted depth plus the height of tide. Stream: signed, positive in the
   area's flood direction (`floodTo`, the way the stream runs near HW+2 at
   Dover: north-east), negative in the ebb direction. */

/** The semi-diurnal period: 12 h 25 min. */
export const TIDE_PERIOD_S = 12 * 3600 + 25 * 60;

/**
 * Dover's tide (Admiralty Tide Tables, the standard port's mean levels above chart datum) and the
 * stream in the strait (Admiralty tidal diamonds as quoted for the Dover–Calais passage): about
 * 2.6 kn north-east-going at HW Dover +2 and 2.9 kn south-west-going at HW Dover −4 at springs, 1.8
 * and 2.0 kn at neaps. Slack near HW −1 and HW +5.
 */
export const DOVER_TIDE = Object.freeze({
  port: 'Dover',
  mhws: 6.8, mhwn: 5.3, mlwn: 2.1, mlws: 0.8,
  floodTo: 'north-east', ebbTo: 'south-west',
  // Hours from HW at which each stream runs fastest, and its rates (kn) at springs and neaps.
  floodPeakH: 2, springs: { flood: 2.6, ebb: 2.9 }, neaps: { flood: 1.8, ebb: 2.0 }
});

const TAU = Math.PI * 2;
const hm = (s) => {
  const m = Math.round((((s % 86400) + 86400) % 86400) / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};

/**
 * A run's tide: springs or neaps, and the time of HW from the run's start.
 * @param {object} cfg       DOVER_TIDE or the like
 * @param {object} o
 * @param {'springs'|'neaps'} o.range
 * @param {number} o.hwS     seconds from the run's start to the HW nearest it (negative: before it)
 * @param {number} [o.utc0]  the run's start, seconds after 0000 UTC (for the HW time's label)
 */
export function createTide(cfg, { range = 'springs', hwS = 0, utc0 = 0 } = {}) {
  const sp = range === 'springs';
  const high = sp ? cfg.mhws : cfg.mhwn, low = sp ? cfg.mlws : cfg.mlwn;
  const mean = (high + low) / 2, amp = (high - low) / 2;
  const rates = sp ? cfg.springs : cfg.neaps;
  const phase = (t) => TAU * (t - hwS) / TIDE_PERIOD_S;
  const tide = {
    cfg, range, hwS, high, low,
    /** Height of tide above chart datum (m) at run time t (s). */
    height: (t) => mean + amp * Math.cos(phase(t)),
    /** Hours from the nearest HW at run time t, in (−6.2, 6.2]. */
    fromHw(t) {
      const h = ((t - hwS) / 3600) % (TIDE_PERIOD_S / 3600);
      const P = TIDE_PERIOD_S / 3600;
      return h > P / 2 ? h - P : h <= -P / 2 ? h + P : h;
    },
    /** Stream rate (kn), positive in the flood direction, at run time t. */
    stream(t) {
      const c = Math.cos(phase(t) - TAU * cfg.floodPeakH * 3600 / TIDE_PERIOD_S);
      return c * (c >= 0 ? rates.flood : rates.ebb);
    },
    /** The briefing's line: the range, HW at the port and the stream now. */
    describe(t = 0) {
      const s = tide.stream(t), h = tide.fromHw(t);
      const way = Math.abs(s) < 0.3 ? 'about slack' : `${Math.abs(s).toFixed(1)} kn ${s > 0 ? cfg.floodTo : cfg.ebbTo}-going`;
      const hwAt = hm(utc0 + hwS);
      return `${sp ? 'Springs' : 'Neaps'}: HW ${cfg.port} ${hwAt} UTC (${high.toFixed(1)} m), LW ${low.toFixed(1)} m. Now HW ${h >= 0 ? '+' : '−'}${Math.abs(h).toFixed(1)} h: height of tide ${tide.height(t).toFixed(1)} m, the stream in the narrows ${way}.`;
    }
  };
  return tide;
}
