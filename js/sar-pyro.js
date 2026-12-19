// Visual signals only. The host records first approaches in exercise seconds. In solo the view does it.
import { NM } from './colreg/sim-core.js';

export const isRaft = kind => kind === 'raft' || kind === 'sart' || kind === 'aissart';

// The exercise's distances, not LSA Code limits. If already close, let the rocket burn out first.
export function approach(raft, t, metres, night) {
  if (night) {
    if (metres <= 3 * NM) raft.rocketAt ??= t;
    if (metres <= 1.8 * NM) raft.handAt ??= Math.max(t, raft.rocketAt + 48);
  } else if (metres <= 2.5 * NM) raft.smokeAt ??= t;
}

// Seconds into a burn, or -1 between burns and after the last one. No draws from the simulation.
function burn(age, seed, duration, count, gap, spread) {
  const interval = duration + gap + (Math.imul(seed, 2654435761) >>> 0) % spread;
  return age >= 0 && age < count * interval && age % interval < duration ? age % interval : -1;
}

// LSA Code 3.2, 3.3 and 4.1.5.1.13–14: six red hand flares and two buoyant smoke signals.
export const handAge = (age, seed) => burn(age, seed, 60, 6, 60, 61);
export const smokeAge = (age, seed) => burn(age, seed, 180, 2, 60, 121);
