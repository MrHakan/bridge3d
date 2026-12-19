/**
 * One switch for every sound the bridge makes: the alarms and warnings, the sound signals, the telegraph's
 * knock, the VHF voice heard and the spoken alerts. Each audio context plays through `output(ctx)`, a gain
 * that this switch sets to 0 or 1, so nothing queues while it is off and the microphone still sends.
 * `?sound=off` (or `on`) sets it for that page; the setup's *Sound* switch keeps it in this browser.
 */
const STORE = 'bridge3d.sound';
const outs = new Map();   // audio context → its gain into the speakers (a few, made once each)
let on = first();

function first() {
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? '').get('sound');
    if (q === 'off' || q === 'on') return q === 'on';
  } catch { /* no address */ }
  try { return globalThis.localStorage?.getItem(STORE) !== 'off'; } catch { return true; }
}

/** Whether the bridge makes sound now. */
export const soundOn = () => on;

/** A new audio context of this browser's kind. */
export const audioContext = () => new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();

/** The node a sound of `ctx` connects to instead of `ctx.destination`. */
export function output(ctx) {
  let g = outs.get(ctx);
  if (!g) {
    g = ctx.createGain();
    g.gain.value = on ? 1 : 0;
    g.connect(ctx.destination);
    outs.set(ctx, g);
  }
  return g;
}

/** Sound on or off at once (a 20 ms fade), and kept in this browser unless `keep` is false. */
export function setSound(value, keep = true) {
  on = !!value;
  for (const [ctx, g] of outs) {
    try { g.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02); } catch { g.gain.value = on ? 1 : 0; }
  }
  if (!on) try { globalThis.speechSynthesis?.cancel(); } catch { /* no speech */ }
  if (keep) try { globalThis.localStorage?.setItem(STORE, on ? 'on' : 'off'); } catch { /* storage off: for this visit */ }
}
