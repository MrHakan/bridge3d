/**
 * Trainee input: the key map (every order on two keys of the trainee's
 * choice, and a controller button) and the controller's axes (a wheel or
 * stick for the helm, a lever for the engine, with a centre dead zone).
 * No DOM: the page reads keys and controllers and asks here what they mean.
 */

/** Every order a key or a controller button can give, in the keys sheet's groups. */
export const ACTIONS = Object.freeze([
  { id: 'port', group: 'Steering', label: 'Helm 5° to port (Shift: 1°). Autopilot: set heading. NFU: hold to move the rudder', keys: ['ArrowLeft', 'a'] },
  { id: 'stbd', group: 'Steering', label: 'Helm 5° to starboard (Shift: 1°). Autopilot: set heading. NFU: hold to move the rudder', keys: ['ArrowRight', 'd'] },
  { id: 'midships', group: 'Steering', label: 'Midships (takes over in hand steering)', keys: ['x'] },
  { id: 'hardPort', group: 'Steering', label: 'Hard a-port (takes over in hand steering)', keys: [] },
  { id: 'hardStbd', group: 'Steering', label: 'Hard a-starboard (takes over in hand steering)', keys: [] },
  { id: 'hand', group: 'Steering', label: 'Hand steering (follow-up)', keys: ['h'] },
  { id: 'nfu', group: 'Steering', label: 'Non-follow-up', keys: ['n'] },
  { id: 'auto', group: 'Steering', label: 'Autopilot', keys: ['p'] },
  { id: 'rudderLimit', group: 'Steering', label: "Autopilot rudder limit: the next one", keys: [] },
  { id: 'ahead', group: 'Engine', label: 'Telegraph one step ahead', keys: ['ArrowUp', 'w'] },
  { id: 'astern', group: 'Engine', label: 'Telegraph one step astern', keys: ['ArrowDown', 's'] },
  { id: 'stop', group: 'Engine', label: 'Telegraph to Stop', keys: [] },
  { id: 'fogProgramme', group: 'Signals', label: 'Fog signal programme: the next (off, making way, stopped, at anchor)', keys: ['f'] },
  { id: 'whistle', group: 'Signals', label: 'Whistle: one prolonged blast (Shift: one short blast)', keys: ['g'] },
  { id: 'lamp', group: 'Signals', label: 'Signal lamp: hold to key it (Morse), at the mast or aimed where the bridge looks', keys: ['y'] },
  { id: 'lookPort', group: 'Lookout', label: 'Look 15° to port', keys: ['q'] },
  { id: 'lookStbd', group: 'Lookout', label: 'Look 15° to starboard', keys: ['e'] },
  { id: 'binoculars', group: 'Lookout', label: 'Binoculars', keys: ['b'] },
  { id: 'bearing', group: 'Lookout', label: "Take the bearing of the view's centre", keys: ['t'] },
  { id: 'identify', group: 'Lookout', label: 'Identify the vessel in the middle of the binoculars (the Identify drill)', keys: ['.'] },
  { id: 'mobMark', group: 'Man overboard', label: "Put in the MOB mark (the ship's position now)", keys: ['o'] },
  { id: 'launchBoat', group: 'Man overboard', label: 'Launch the rescue boat', keys: ['l'] },
  { id: 'anchors', group: 'Anchors', label: 'Forecastle panel: anchors and cable', keys: ['j'] },
  { id: 'anchorLetGo', group: 'Anchors', label: "Let go the panel's anchor", keys: [] },
  { id: 'anchorHoldOn', group: 'Anchors', label: "Hold on the panel's cable", keys: [] },
  { id: 'anchorHeaveUp', group: 'Anchors', label: "Heave up the panel's anchor", keys: [] },
  { id: 'sounder', group: 'Echo sounder', label: 'Echo sounder: open or close', keys: ['u'] },
  { id: 'tugs', group: 'Tugs and thruster', label: 'Tugs panel: the tugs\' orders and the bow thruster', keys: ['i'] },
  { id: 'thrusterPort', group: 'Tugs and thruster', label: 'Bow thruster a step to port', keys: ['z'] },
  { id: 'thrusterStbd', group: 'Tugs and thruster', label: 'Bow thruster a step to starboard', keys: ['c'] },
  { id: 'thrusterStop', group: 'Tugs and thruster', label: 'Bow thruster stop', keys: [] },
  { id: 'ack', group: 'Alerts', label: 'Acknowledge the top alert', keys: ['k'] },
  { id: 'silence', group: 'Alerts', label: 'Silence the sound for 30 s', keys: ['m'] },
  { id: 'sound', group: 'Alerts', label: 'Every sound on or off (alarms, signals, VHF voice, spoken alerts)', keys: ['r'] },
  { id: 'talk', group: 'Radio', label: 'VHF: hold to talk on the set\'s channel (a multiplayer exercise)', keys: ['v'] },
  { id: 'cancelTrack', group: 'Radar', label: 'Cancel the selected track (Shift: every track)', keys: ['Delete'] },
  { id: 'pause', group: 'Simulation', label: 'Pause or resume', keys: [' '] },
  { id: 'warpDown', group: 'Simulation', label: 'Time warp down', keys: ['['] },
  { id: 'warpUp', group: 'Simulation', label: 'Time warp up', keys: [']'] },
  { id: 'layoutBridge', group: 'Simulation', label: 'Bridge layout', keys: ['1'] },
  { id: 'layoutEcdis', group: 'Simulation', label: 'ECDIS layout', keys: ['2'] },
  { id: 'layoutRadar', group: 'Simulation', label: 'Radar layout', keys: ['3'] },
  { id: 'layoutWindow', group: 'Simulation', label: 'Window layout', keys: ['4'] },
  { id: 'conningPanel', group: 'Simulation', label: 'FPS view: the conning panel under it, shown or folded away', keys: ['0'] },
  { id: 'layoutInstructor', group: 'Simulation', label: 'Instructor station (the host of a multiplayer exercise)', keys: ['5'] },
  { id: 'layoutGmdss', group: 'Simulation', label: 'GMDSS station: Inmarsat-C, NAVTEX and VHF DSC', keys: ['6'] },
  { id: 'help', group: 'Simulation', label: 'Keys and controls', keys: ['F1', '?'] },
]);

/** Keys the browser or the page keep for themselves: not offered for orders. */
export const RESERVED = Object.freeze(['Escape', 'Tab', 'Enter', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Backspace']);

/** The key's name as the map stores it: letters lower-case, so Shift+A is A. */
export const keyName = (key) => (key && key.length === 1 ? key.toLowerCase() : key);

/**
 * The key a keyboard event is for, as the map stores it: the keypad's keys by their own names
 * (Numpad1 is not the 1 above the letters), every other key by what it types.
 * @param {{key:string, code?:string, location?:number}} ev
 */
export const keyOf = (ev) => (ev.location === 3 && /^Numpad/.test(ev.code ?? '') ? ev.code : keyName(ev.key));

/**
 * Whether Shift held with this key is the order's modifier (1° steps, every track) and not part
 * of the key itself: it is for letters and named keys, not for a character typed with Shift (?).
 */
export const shiftModifies = (key) => !!key && (key.length > 1 || key.toLowerCase() !== key.toUpperCase());

/**
 * Whether a key event is a plain key that can be an order: not with Cmd or Ctrl (the browser's),
 * nor Alt with a letter, digit or named key. Option (macOS) and AltGr type characters on many
 * layouts ([ and ] on a Turkish or German one): such a character is a key of its own.
 * @param {{key:string, altKey?:boolean, ctrlKey?:boolean, metaKey?:boolean, getModifierState?:(k:string)=>boolean}} ev
 */
export function plainKey(ev) {
  if (ev.metaKey) return false;
  const alt = ev.altKey || !!ev.getModifierState?.('AltGraph');
  if (!alt) return !ev.ctrlKey;
  return typeof ev.key === 'string' && ev.key.length === 1 && !/^[a-z0-9 ]$/i.test(ev.key);
}

/** How a key is shown in the sheet. */
export function keyLabel(key) {
  if (!key) return '—';
  const names = { ' ': 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Delete' };
  const pad = { NumpadAdd: '+', NumpadSubtract: '−', NumpadMultiply: '×', NumpadDivide: '/', NumpadDecimal: '.', NumpadEnter: 'Enter', NumpadEqual: '=', NumpadComma: ',' };
  if (/^Numpad/.test(key)) return `Num ${pad[key] ?? key.slice(6)}`;
  return names[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}

/**
 * The input settings: two keys and one controller button per order, and the
 * controller's axes. Unknown or bad stored values fall back to the defaults.
 */
export const INPUT_DEFAULTS = Object.freeze({
  pad: Object.freeze({ enabled: false, helmAxis: 0, helmInvert: false, engineAxis: -1, engineInvert: true, deadZone: 0.1 }),
});

export function createInput(stored = null) {
  const keys = new Map();
  const buttons = new Map();
  // The controller settings, frozen: read every frame, copied only when they change.
  let pad = INPUT_DEFAULTS.pad;

  function reset() {
    keys.clear();
    buttons.clear();
    for (const a of ACTIONS) keys.set(a.id, [a.keys[0] ?? null, a.keys[1] ?? null]);
    pad = INPUT_DEFAULTS.pad;
  }
  reset();
  if (stored && typeof stored === 'object') {
    for (const a of ACTIONS) {
      const k = stored.keys?.[a.id];
      if (Array.isArray(k)) keys.set(a.id, [0, 1].map((i) => (typeof k[i] === 'string' && !RESERVED.includes(k[i]) ? keyName(k[i]) : null)));
      const b = stored.buttons?.[a.id];
      if (Number.isInteger(b) && b >= 0) buttons.set(a.id, b);
    }
    const p = stored.pad ?? {};
    const axis = (v, d) => (Number.isInteger(v) && v >= -1 && v < 16 ? v : d);
    pad = Object.freeze({
      enabled: p.enabled === true,
      helmAxis: axis(p.helmAxis, pad.helmAxis),
      helmInvert: p.helmInvert === true,
      engineAxis: axis(p.engineAxis, pad.engineAxis),
      engineInvert: p.engineInvert !== false,
      deadZone: Number.isFinite(p.deadZone) ? Math.min(0.5, Math.max(0, p.deadZone)) : pad.deadZone,
    });
    // An order added since the map was stored keeps its default keys only where the stored map
    // does not use them: the trainee's own keys win.
    const mine = new Set();
    for (const a of ACTIONS) if (Array.isArray(stored.keys?.[a.id])) for (const k of keys.get(a.id)) if (k) mine.add(k);
    for (const a of ACTIONS) if (!Array.isArray(stored.keys?.[a.id])) keys.set(a.id, keys.get(a.id).map((k) => (k && mine.has(k) ? null : k)));
    // A key or a button stored on two orders (an edited file) stays on the first only.
    const seen = new Set();
    for (const a of ACTIONS) keys.set(a.id, keys.get(a.id).map((k) => (k && !seen.has(k) ? (seen.add(k), k) : null)));
    const seenB = new Set();
    for (const a of ACTIONS) {
      const b = buttons.get(a.id);
      if (b === undefined) continue;
      if (seenB.has(b)) buttons.delete(a.id); else seenB.add(b);
    }
  }

  return {
    /** The order a key gives, or null. */
    actionOf(key) {
      const k = keyName(key);
      for (const [id, ks] of keys) if (ks.includes(k)) return id;
      return null;
    },
    /** The order a controller button gives, or null. */
    actionOfButton(index) {
      for (const [id, b] of buttons) if (b === index) return id;
      return null;
    },
    keysOf: (id) => [...(keys.get(id) ?? [null, null])],
    buttonOf: (id) => buttons.get(id) ?? null,
    /**
     * Puts a key in an order's slot (0 or 1); null clears it. A key on another
     * order moves here, and that order is returned so the page can say so.
     */
    bindKey(id, slot, key) {
      if (!keys.has(id) || (slot !== 0 && slot !== 1)) return { error: 'no such order' };
      const k = key == null ? null : keyName(key);
      if (k && RESERVED.includes(k)) return { error: `${keyLabel(k)} is kept by the browser` };
      let moved = null;
      if (k) {
        for (const [other, ks] of keys) {
          const i = ks.indexOf(k);
          if (i >= 0 && !(other === id && i === slot)) { ks[i] = null; if (other !== id) moved = other; }
        }
      }
      keys.get(id)[slot] = k;
      return { moved };
    },
    bindButton(id, index) {
      if (!keys.has(id)) return { error: 'no such order' };
      let moved = null;
      if (index != null) for (const [other, b] of buttons) if (b === index && other !== id) { buttons.delete(other); moved = other; }
      if (index == null) buttons.delete(id);
      else buttons.set(id, index);
      return { moved };
    },
    /** The controller settings (frozen; setPad replaces them). */
    get pad() { return pad; },
    setPad(p) { pad = createInput({ pad: { ...pad, ...p } }).pad; },
    reset,
    toJSON() {
      return { keys: Object.fromEntries(keys), buttons: Object.fromEntries(buttons), pad };
    },
  };
}

/** An axis reading through the dead zone, rescaled so it still reaches ±1. */
export function axisValue(raw, deadZone = 0, invert = false) {
  if (!Number.isFinite(raw)) return 0;
  const v = Math.max(-1, Math.min(1, raw)) * (invert ? -1 : 1);
  const a = Math.abs(v);
  if (a <= deadZone) return 0;
  return Math.sign(v) * (a - deadZone) / (1 - deadZone);
}

/** The helm order (whole degrees) for an axis value; full travel is hard over. */
export const helmFromAxis = (v, max = 35) => Math.round(v * max) || 0;

/**
 * An axis order that holds until the reading is clearly past the next step: `step(v)` is read
 * `margin` either side of v, and the last order stays while either reading still gives it. So a
 * reading resting on a boundary does not flick between two orders.
 * @param {(v:number) => number} step
 * @param {number} v the axis value
 * @param {number|null} last the order the axis last gave (null: none yet)
 * @param {number} margin in axis units
 */
export function steadyStep(step, v, last, margin) {
  // The centre and the ends are always their own order (STOP, midships, hard over); from the
  // centre an axis moves off only once clearly past it, so the dead zone's edge does not flicker.
  if (last === null || v === 0 || Math.abs(v) >= 1) return step(v);
  if (last === 0 && Math.abs(v) < margin) return 0;
  const lo = step(v - margin), hi = step(v + margin);
  return lo === last || hi === last ? last : step(v);
}

/**
 * The telegraph order for a lever: the centre (inside the dead zone) is STOP,
 * forward travel steps through the ahead orders and back through the astern
 * orders, each order taking an equal share of its side.
 */
export function telegraphFromAxis(v, maxAhead = 4, maxAstern = 3) {
  if (v > 0) return Math.max(1, Math.ceil(v * maxAhead - 1e-9));
  if (v < 0) return -Math.max(1, Math.ceil(-v * maxAstern - 1e-9));
  return 0;
}
