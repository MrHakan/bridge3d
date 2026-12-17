// One ship, a bridge team: her master (the station whose ship it is) and up to two more stations aboard
// her, the helmsman and the officer of the watch. Kept free of the DOM so node tests can run it.
//
//   · Master – sees the bridge windows, gives the engine orders on the telegraph, and cons her: with a
//              helmsman aboard his helm orders are words to the helmsman, not the wheel.
//   · Helmsman – has the wheel and the steering modes alone, and does what he is told (he repeats the order
//              when it is done). Sees out of the windows; no radar, no ECDIS.
//   · Officer of the watch – has the radar and the ECDIS and keeps the lookout; reports to the master.
//              No wheel, no telegraph.
//
// The ship is run where her master is (his station reports her to the host, as any ship's does); the host
// passes his reports on to the others aboard (`b3d:crew`), and their orders to him (`b3d:order`, then
// `b3d:bridge`). A role nobody holds is the master's.
import { CREW_ROLES } from './codec.js';

export { CREW_ROLES };

export const CREW_TEXT = Object.freeze({ master: 'Master', helm: 'Helmsman', oow: 'Officer of the watch' });

/** The layouts each role works in (js/main.js `setLayout`): the master's only once an OOW is aboard. */
export const CREW_LAYOUTS = Object.freeze({
  master: Object.freeze(['window', 'gmdss', 'instructor']),
  helm: Object.freeze(['window']),
  oow: Object.freeze(['bridge', 'ecdis', 'radar', 'window', 'gmdss'])
});

/** Input actions (js/input.js ids) that move the wheel or the steering: the helmsman's once one is aboard. */
export const HELM_ACTIONS = Object.freeze(['port', 'stbd', 'midships', 'hardPort', 'hardStbd', 'hand', 'nfu', 'auto', 'rudderLimit']);
/** Input actions that move the engines: the master's alone. */
export const ENGINE_ACTIONS = Object.freeze(['ahead', 'astern', 'stop']);

/** Which bridge words a role may send on: the helmsman's wheel; anyone's word. */
export function crewMay(role, kind) {
  if (kind === 'word') return role === 'master' || CREW_ROLES.includes(role);
  return role === 'helm';
}

/**
 * Whether a station in `role` may take `action` (an input id) on a bridge whose crew is `aboard` (the
 * roles held, beyond the master). The helm is the helmsman's when one is aboard (the master's keys give the
 * orders instead: `helmOrder`); the engines are the master's.
 */
export function crewAction(role, action, aboard = []) {
  if (role === 'master' || !role) return true;
  if (ENGINE_ACTIONS.includes(action)) return false;
  if (HELM_ACTIONS.includes(action)) return role === 'helm';
  return true;
}

/** The layouts a station in `role` may show, with `aboard` the crew's roles: all, for a master alone. */
export function crewLayouts(role, aboard = []) {
  if (!role || (role === 'master' && !aboard.includes('oow'))) return null;
  return CREW_LAYOUTS[role] ?? null;
}

/** A helm order in words (SMCP A.918(22) A1/2.1): "Midships", "Port 10", "Hard a-port". */
export function helmWords(deg, max = 35) {
  const d = Math.round(deg);
  if (d === 0) return 'Midships';
  const side = d < 0 ? 'port' : 'starboard';
  if (Math.abs(d) >= max) return `Hard a-${side}`;
  return `${side === 'port' ? 'Port' : 'Starboard'} ${Math.abs(d)}`;
}

const pad3 = (v) => String(Math.round(((v % 360) + 360) % 360)).padStart(3, '0');

/** An order in words: a helm order, a course to steer, or a steering mode. */
export function orderWords(o, max = 35) {
  if (o.kind === 'helm') return helmWords(o.v, max);
  if (o.kind === 'set') return `Steer ${pad3(o.v)}`;
  if (o.kind === 'mode') return o.v === 'auto' ? 'Autopilot' : o.v === 'nfu' ? 'Non-follow-up steering' : 'Hand steering';
  return o.text ?? '';
}

/** The helmsman's report that an order is carried out (SMCP A1/2.1): "Wheel port 10", "Steering 090". */
export function reportWords(o, max = 35) {
  if (o.kind === 'helm') { const w = helmWords(o.v, max); return `Wheel ${w[0].toLowerCase()}${w.slice(1)}`; }
  if (o.kind === 'set') return `Steering ${pad3(o.v)}`;
  if (o.kind === 'mode') return `${orderWords(o, max)} on`;
  return '';
}

/** Whether her helm and steering are as order `o` says (her `own` and `steering`). */
export function orderDone(o, own, steering) {
  if (!o) return false;
  if (o.kind === 'helm') return steering.mode === 'hand' && Math.round(own.helm ?? 0) === o.v;
  if (o.kind === 'set') return steering.mode === 'auto' && Math.round(steering.setHeading) === o.v;
  if (o.kind === 'mode') return steering.mode === o.v;
  return false;
}

/**
 * The master's helm orders and the helmsman's answers, on either station: the order standing, when it was
 * given, and how long the helmsman took to carry it out (the debrief's).
 */
export function createHelmOrders() {
  const x = {
    /** The order standing: { kind, v, text, at } (seconds of her run), or null. */
    standing: null,
    /** Orders carried out: { text, at, took } (s). */
    done: [],
    /** The master gives an order; the next replaces it. */
    give(o, at) { x.standing = { ...o, text: orderWords(o), at }; return x.standing; },
    /** Whether the standing order is carried out now: it is taken off and logged (once). */
    check(own, steering, at) {
      const o = x.standing;
      if (!o || !orderDone(o, own, steering)) return null;
      x.standing = null;
      const d = { kind: o.kind, v: o.v, text: o.text, at: o.at, took: Math.max(0, at - o.at) };
      x.done.push(d);
      return d;
    }
  };
  return x;
}
