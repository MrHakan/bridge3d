/* Signal lamp (the daylight signalling lamp, SOLAS V/19.2.2.2, IMO MSC.95(72); used as a light to
   attract attention too, COLREG Rule 36) keyed by hand, and Morse read off its flashes. No DOM.

   Keyed: on while the key or the button is held, aimed where the bridge looks. Seen: within its beam
   (MSC.95(72): a half peak divergence of 9° at most and a tenth peak divergence of 14°, so half the peak
   4.5° off its axis and a tenth 7° off, as wide as the standard allows) and range. Read: the
   flashes' lengths and the dark between them, measured against the sender's own speed (a dot is a
   unit, a dash three; one unit dark inside a letter, three between letters, seven between words:
   ITU-R M.1677-1). */

export const MORSE = Object.freeze({
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-', '+': '.-.-.'
});
const LETTER = Object.freeze(Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k])));

export const LAMP_GUIDE = Object.freeze({
  /** A unit (s) taken for one flash alone or flashes all alike: 6 words a minute (1.2 / wpm). */
  unitS: 0.2,
  /** Dark this many units (and at least `endS`) ends what is being sent. */
  endUnits: 10,
  endS: 2.5,
  /** A flash held this long (s) is a steady light, not Morse: a light to attract attention. */
  steadyS: 4,
  /** Seen this far (NM): by day the least MSC.95(72) 5.2.1 asks (2 NM at a transmission of 0.8); at night the guide's. */
  dayNm: 2,
  nightNm: 6,
  /** The all-round signalling light at the truck of her main mast: at night as far as the manoeuvring light has
   *  to be seen (5 NM, COLREG Annex I/12); by day the exercise's figure, an all-round light being no beam. */
  mastDayNm: 1,
  mastNightNm: 5,
  /** The beam: half its peak this far off its axis (deg), a tenth this far, none beyond `edgeDeg`. */
  halfDeg: 4.5,
  tenthDeg: 7,
  edgeDeg: 8
});

/** Text in Morse: letters by one space, words by ' / '. Characters with no code are left out. */
export function toMorse(text) {
  return String(text).toUpperCase().trim().split(/\s+/).map((w) => [...w].map((c) => MORSE[c]).filter(Boolean).join(' ')).filter(Boolean).join(' / ');
}

/**
 * Flashes as text. `flashes` are [on, off] pairs in seconds from its start: each flash's start and end.
 * The unit is read from the flashes themselves: the dots and dashes split at the widest gap between the
 * sorted flash lengths when the longest is over twice the shortest, else by `unitS`.
 * @returns {{ text: string, code: string, unit: number }}
 */
export function readFlashes(flashes, { unitS = LAMP_GUIDE.unitS } = {}) {
  if (!flashes.length) return { text: '', code: '', unit: unitS };
  const lens = flashes.map(([a, b]) => b - a).sort((x, y) => x - y);
  let cut = 2 * unitS;
  if (lens.at(-1) > 2 * lens[0]) {
    let gap = 0;
    for (let i = 1; i < lens.length; i++) {
      const g = lens[i] / lens[i - 1];
      if (g > gap) { gap = g; cut = Math.sqrt(lens[i] * lens[i - 1]); }
    }
  }
  const dots = lens.filter((l) => l < cut), dashes = lens.filter((l) => l >= cut);
  const mean = (a) => a.reduce((t, v) => t + v, 0) / a.length;
  const unit = dots.length ? mean(dots) : dashes.length ? mean(dashes) / 3 : unitS;
  let code = '', text = '', sym = '';
  const end = () => { if (sym) { text += LETTER[sym] ?? '*'; code += (code && !code.endsWith(' ') ? ' ' : '') + sym; sym = ''; } };
  flashes.forEach(([a, b], i) => {
    if (i) {
      const dark = a - flashes[i - 1][1];
      if (dark >= 5 * unit) { end(); text += ' '; code += ' / '; } else if (dark >= 2 * unit) end();
    }
    sym += b - a >= cut ? '-' : '.';
  });
  end();
  return { text: text.replace(/\s+/g, ' ').trim(), code: code.replace(/\s+/g, ' ').trim(), unit };
}

/**
 * One lamp's flashes, as keyed (own) or seen (another ship's, from its edges): `set(on, t)` at each change,
 * `step(t)` now and then. A sending ends after `endUnits` units dark (at least `endS`): `onText` is called with
 * what it read, and a light held over `steadyS` is reported once as a steady light.
 */
export function createLampReader({ onText = null, guide = LAMP_GUIDE } = {}) {
  const st = { on: false, since: 0, flashes: [], t0: 0, lastOff: -Infinity, steady: false };
  function finish() {
    if (!st.flashes.length) return;
    const r = readFlashes(st.flashes.map(([a, b]) => [a - st.t0, b - st.t0]), guide);
    const out = { ...r, at: st.t0, flashes: st.flashes.length };
    st.flashes = [];
    onText?.(out);
  }
  return {
    state: st,
    set(on, t) {
      if (on === st.on) return;
      if (on) {
        if (!st.flashes.length) st.t0 = t;
        st.on = true; st.since = t; st.steady = false;
      } else {
        st.on = false;
        if (!st.steady) st.flashes.push([st.since, t]);
        st.lastOff = t;
      }
    },
    step(t) {
      if (st.on && !st.steady && t - st.since > guide.steadyS) {
        st.steady = true;
        finish();
        onText?.({ text: '', code: '', steady: true, at: st.since });
      }
      if (!st.on && st.flashes.length) {
        const unit = readFlashes(st.flashes.map(([a, b]) => [a - st.t0, b - st.t0]), guide).unit;
        if (t - st.lastOff > Math.max(guide.endS, guide.endUnits * unit)) finish();
      }
    }
  };
}

/** How far (m) a lamp is seen: by day or night (`day` 0..1), no further than the visibility; `mast`: the all-round light. */
export function lampRangeM(day, visM = Infinity, guide = LAMP_GUIDE, mast = false) {
  const at = mast ? guide.mastNightNm : guide.nightNm, by = mast ? guide.mastDayNm : guide.dayNm;
  const nm = at + (by - at) * Math.max(0, Math.min(1, day));
  return Math.min(nm * 1852, visM);
}

/** The beam's intensity (0..1) this far (deg) off its axis: 1 on it, ½ at `halfDeg`, ⅒ at `tenthDeg`, 0 at `edgeDeg`. */
export function beamAt(off, guide = LAMP_GUIDE) {
  const a = Math.abs(off), { halfDeg: h, tenthDeg: t, edgeDeg: e } = guide;
  if (a <= h) return 2 ** -((a / h) ** 2);
  if (a <= t) return 0.5 * 0.2 ** ((a - h) / (t - h));
  return a >= e ? 0 : 0.1 * (e - a) / (e - t);
}

/**
 * How bright (0..1) a lamp at `lamp` {e, n, aim (deg true)} is seen from `at` {e, n}: in its beam, within its
 * range (fading over its last fifth), by day or night (`day` 0..1) and in the visibility (`visM`).
 */
export function lampSeen(lamp, at, { day = 1, visM = Infinity } = {}, guide = LAMP_GUIDE) {
  const de = at.e - lamp.e, dn = at.n - lamp.n, d = Math.hypot(de, dn);
  const range = lampRangeM(day, visM, guide, !!lamp.mast);
  if (d >= range) return 0;
  // The all-round light has no beam to be out of.
  if (lamp.mast) return Math.min(1, (range - d) / (0.2 * range));
  const brg = (Math.atan2(de, dn) * 180 / Math.PI + 360) % 360;
  const off = ((brg - lamp.aim + 540) % 360) - 180;
  const fade = Math.min(1, (range - d) / (0.2 * range));
  return beamAt(off, guide) * fade;
}

/** Flashes (s from 0) keying `text` at `unit` seconds: [on, off] pairs. */
export function keyText(text, unit = LAMP_GUIDE.unitS) {
  const out = [];
  let t = 0;
  const words = String(text).toUpperCase().trim().split(/\s+/).map((w) => [...w].map((c) => MORSE[c]).filter(Boolean)).filter((w) => w.length);
  words.forEach((w, wi) => {
    w.forEach((code, ci) => {
      [...code].forEach((sym, si) => {
        const len = (sym === '.' ? 1 : 3) * unit;
        out.push([t, t + len]);
        t += len + (si < code.length - 1 ? unit : 0);
      });
      if (ci < w.length - 1) t += 3 * unit;
    });
    if (wi < words.length - 1) t += 7 * unit;
  });
  return out;
}

/**
 * Every lamp of the exercise, as this bridge has them: her own (keyed by hand) and other ships' (their edges
 * from the network, or a ship of the traffic answering). Times are seconds of this page's clock (`now`), and
 * another bridge's edges carry her own clock (`w`, ms): each sending of hers is shown `delayS` after its first
 * edge came, so the flashes keep their lengths through the network's unevenness.
 *
 * `step(now, { own, day, visM })` shows them and reads them; `onRead` gets each sending read: { kind: 'sent' }
 * for her own, { kind: 'seen', ship, brg, seen } for another ship's she saw (its light came this bright, 0..1,
 * at its brightest towards her), with `text`, `code` and `steady`.
 */
export function createLamps({ onRead = null, delayS = 1.2, guide = LAMP_GUIDE } = {}) {
  // `mast`: she keys the all-round light at her mast; false, the daylight signalling lamp aimed by hand.
  const own = { on: false, aim: 0, since: 0, mast: true };
  const ownReader = createLampReader({ guide, onText: (r) => onRead?.({ kind: 'sent', ...r }) });
  /** Another ship's lamp: id → { ship, queue, offset, on, aim, reader, seen, idleAt }. */
  const ships = new Map();
  let ctx = { own: null, day: 1, visM: Infinity };

  function entry(ship) {
    let x = ships.get(ship.id);
    if (!x) {
      x = { ship, queue: [], offset: null, on: false, aim: 0, mast: false, seen: 0, lastAt: -Infinity };
      x.reader = createLampReader({
        guide,
        onText: (r) => {
          const seen = x.seen;
          if (!r.steady) x.seen = 0;
          if (seen < 0.15 || !ctx.own) return;
          const de = x.ship.e - ctx.own.e, dn = x.ship.n - ctx.own.n;
          const brg = (Math.atan2(de, dn) * 180 / Math.PI + 360) % 360;
          onRead?.({ kind: 'seen', ship: x.ship, brg, seen, ...r });
        }
      });
      ships.set(ship.id, x);
    }
    x.ship = ship;
    return x;
  }
  /** Brightness of ship `x`'s lamp at her: 0 when off. */
  function brightness(x) {
    if (!x.on || !ctx.own) return 0;
    return lampSeen({ e: x.ship.e, n: x.ship.n, aim: x.aim, mast: x.mast }, ctx.own, ctx);
  }

  return {
    own,
    ships,
    /** Her lamp keyed on or off now, aimed at `aim` (deg true): the edge for the other bridges, or null. */
    key(on, now, aim = own.aim) {
      on = !!on;
      if (on === own.on) return null;
      own.on = on;
      own.aim = ((aim % 360) + 360) % 360;
      if (on) own.since = now;
      ownReader.set(on, now);
      return { on, w: Math.round(now * 1000), a: Math.round(own.aim) % 360, mast: own.mast };
    },
    /** Her lamp turned while lit (the bridge looks round): the new aim. */
    aim(aim) { own.aim = ((aim % 360) + 360) % 360; },
    /** An edge of another ship's lamp, on her own clock `w` (ms), aimed `a` (deg true): came now. */
    remote(ship, { on, w, a, mast = false }, now) {
      const x = entry(ship);
      const t = w / 1000;
      const last = x.queue.length ? x.queue.at(-1).t : x.lastAt;
      // A new sending (the lamp dark a while): shown `delayS` from now.
      if (x.offset === null || (!x.on && !x.queue.length && t - last > guide.endS)) x.offset = now - t + delayS;
      if (t < last) return;
      x.queue.push({ on: !!on, t, a: ((a % 360) + 360) % 360, mast: !!mast });
    },
    /** A ship's lamp keyed with `text` from `at` (this clock): a ship of the traffic answering, on the all-round
     *  light at her mast, or on a lamp aimed `aim` (deg true). */
    play(ship, text, at, aim = null, unit = 0.24) {
      const mast = aim === null, a0 = aim ?? 0;
      const x = entry(ship);
      x.offset = 0;
      for (const [a, b] of keyText(text, unit)) {
        x.queue.push({ on: true, t: at + a, a: a0, mast }, { on: false, t: at + b, a: a0, mast });
      }
    },
    /** Whether ship `id`'s lamp shows now, and where it is aimed: for the 3D view. */
    shown(id) { const x = ships.get(id); return x && x.on ? x : null; },
    brightness,
    step(now, c = {}) {
      ctx = { own: c.own ?? ctx.own, day: c.day ?? ctx.day, visM: c.visM ?? ctx.visM };
      ownReader.step(now);
      for (const x of ships.values()) {
        const local = now - (x.offset ?? 0);
        while (x.queue.length && x.queue[0].t <= local) {
          const q = x.queue.shift();
          x.on = q.on;
          x.aim = q.a;
          x.mast = q.mast;
          x.lastAt = q.t;
          x.reader.set(q.on, q.t);
        }
        x.seen = Math.max(x.seen, brightness(x));
        x.reader.step(local);
      }
    },
    /** Every lamp dark and forgotten (a new run). */
    reset() { ships.clear(); if (own.on) ownReader.set(false, own.since); own.on = false; }
  };
}

/** A sending that calls an unknown ship (AA, the general call) or asks her name. */
export const callsForName = (text) => /(^|\s)(AA|AAA|WHAT SHIP|WHO)(\s|$)/.test(String(text).toUpperCase()) || /^(AA)+$/.test(String(text).replace(/\s+/g, ''));
