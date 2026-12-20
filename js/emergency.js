/** The bridge end of two drills. All times, the muster list, damage and orders are the
 * exercise's, not statutory limits or instructions for a particular ship. */
import { createFlooding } from './keel.js';

export const EMERGENCY_DRILLS = Object.freeze({ off: 'Off', fire: 'Fire in the engine room', flooding: 'Flooding after contact' });
// LSA Code (MSC.48(66)) 7.2.1.1: seven or more short, then one long, whistle and bells.
export const GENERAL_ALARM = 'SSSSSSSP';
export const EMERGENCY_GUIDE = Object.freeze({ start: 5, patrol: 8, sounding: 10, patch: 55, spread: 60, warning: 20, radio: 90 });
const G = EMERGENCY_GUIDE;
const parties = [['Bridge', 4, 10], ['Deck', 9, 25], ['Engine', 7, 45]];
// Order, report on the bridge, seconds allowed from the first alarm or contact.
const common = [
  ['ack', 'Alarm acknowledged', 30], ['master', 'Master called', 45],
  ['alarm', 'General alarm sounded', 60], ['muster', 'Crew called to stations', 90],
  ['count', 'All hands accounted for', 180]
];
const fireOrders = [
  ['patrol', 'Patrol called', 30], ['fans', 'Engine room fans stopped', 90],
  ['dampers', 'Fire dampers shut', 100], ['doors', 'Fire doors shut', 100],
  ['pump', 'Emergency fire pump running', 100], ['isolate', 'Fuel and hydraulic oil shut off, machinery stopped', 120],
  ['arm', 'Engine room selected, CO₂ warning sounding', 210], ['release', 'CO₂ released. Keep sealed. No entry.', 270]
];
const floodOrders = [
  ['close', 'Watertight doors shut', 30], ['sound', 'Soundings ordered', 45],
  ['patch', 'Damage party ordered to patch the hole', 100], ['transfer', 'Ballast ordered to port', 240]
];

export function createEmergency(mode, { own, keel, dsc, record } = {}) {
  const fire = mode === 'fire';
  if (!fire && mode !== 'flooding') return { on: false };
  const orders = common.concat(fire ? fireOrders : floodOrders);
  const at = {}, flood = fire ? null : createFlooding(keel);
  const d = {
    on: true, mode, fire, time: 0, at, orders, flood, dsc, count: 0, aboard: parties.reduce((n, p) => n + p[1], 0),
    report: 'On watch.', patrol: '', sounding: '', alarmOn: false, moving: false,
    tally: '',
    alert: { id: 'emergency', level: 'alarm', text: fire ? 'Fire detector: engine room' : 'Contact: flooding forward to starboard' },
    step, act, ready,
    get sealed() { return !!(at.fans && at.dampers && at.doors); },
    get warning() { return at.arm ? Math.max(0, Math.ceil(at.arm + G.warning - d.time)) : 0; }
  };
  let received = 0, nextSound = Infinity;
  function tally() {
    d.tally = parties.map(([name, n]) => `${name} ${at[name] ? n : '–'}`).join(' · ') + ` · ${d.count}/${d.aboard}`;
  }
  tally();
  function note(text) { record?.event(d.time, 'note', text); }
  function report(id, text) { at[id] = d.time; d.report = text; note(text); }

  // MCA MGN 354 (M+F), §§2.4–2.6: nobody left inside, full count, space sealed,
  // fans and machinery stopped, fuel and hydraulic oil isolated. The master orders release.
  function ready(id) {
    if (id === 'alarm') return !!at.start && !d.alarmOn;
    if (!at.start || at[id]) return false;
    switch (id) {
      case 'muster': return !!at.alarm;
      case 'count': return d.count === d.aboard;
      case 'isolate': return !!at.confirmed;
      case 'arm': return !!(at.master && at.confirmed && at.count && d.sealed && at.isolate);
      case 'release': return !!at.arm && !d.warning && !!at.count && d.sealed && !!at.isolate;
      case 'patch': return !!(at.close && at.sounded && at.muster);
      case 'transfer': return !!(at.master && at.patched && keel.gmFluid > 0 && flood.list > 0);
      default: return true;
    }
  }
  function act(id) {
    if (id === 'stop' && d.alarmOn) { d.alarmOn = false; note('General alarm stopped.'); return true; }
    const order = orders.find((o) => o[0] === id);
    if (!order || !ready(id)) return false;
    at[id] ??= d.time; // Repeating the general alarm cannot change the first order.
    note(order[1]);
    if (id === 'alarm') d.alarmOn = true;
    if (id === 'sound') nextSound = d.time + G.sounding;
    if (id === 'isolate') own.telegraph = own.engine = 0;
    if (id === 'transfer') d.moving = true;
    if (id === 'arm' || id === 'release') d.report = order[1];
    return true;
  }
  function step(dt) {
    d.time += dt;
    if (d.time < G.start) return;
    if (!at.start) {
      report('start', d.alert.text);
      dt = d.time - G.start;
    }
    if (received < parties.length && d.time >= at.muster + parties[received][2]) {
      const [party, n] = parties[received++];
      d.count += n;
      report(party, `${party} party: ${n} present.${fire && party === 'Engine' ? ' Engine room clear.' : ''}`);
      tally();
    }
    if (fire) {
      if (!at.confirmed && d.time >= at.patrol + G.patrol) {
        d.patrol = 'Patrol: oil fire beyond control. Withdrawing. Need immediate assistance.';
        report('confirmed', d.patrol); at.distress = d.time;
      }
      return;
    }
    if (!at.patched && d.time >= at.patch + G.patch) report('patched', 'Damage party: patch holding. No more water coming in.');
    flood.step(dt, !!at.close, !!at.patched, d.moving);
    if (d.moving && (flood.shifted >= flood.reserve || flood.list <= 0)) {
      d.moving = false;
      report('stopped', flood.list > 0 ? 'Transfer stopped. No more ballast available.' : 'Upright. Transfer stopped.');
    }
    if (d.time >= nextSound || (at.patched && at.patched === d.time)) {
      at.sounded ??= d.time;
      d.sounding = `Wing spaces, ${Math.floor(d.time)} s: forward ${flood.forward.toFixed(2)} m, next aft ${flood.next.toFixed(2)} m.`;
      nextSound = at.patched ? Infinity : d.time + 15;
      if (at.sounded === d.time || at.patched === d.time) note(d.sounding);
    }
    if (!at.distress && !at.close && d.time >= at.start + G.spread) {
      report('distress', 'Water spreading aft. Need immediate assistance.');
    }
    if (!at.assessed && at.sounded && at.close) {
      report('assessed', 'Doors holding. No further spread aft.');
    }
  }
  return d;
}

export function emergencyTask(d) {
  const job = d.fire ? 'Check the detector with the patrol. Isolate the engine room, start the emergency pump and account for everyone before fixed CO₂ on the master’s order.'
    : 'After contact shut the watertight doors, take soundings and have the hole patched. Check GM before transferring ballast.';
  return `${job} Call the master, sound the general alarm and muster. Use VHF DSC (6): urgency if contained, distress and MAYDAY on 16 if she needs immediate help.`;
}

/** Read the set itself, including a call made just before opening the debrief. */
export function emergencyRows(d, { over = false } = {}) {
  if (!d?.on) return [];
  const { at, dsc } = d;
  const rows = [];
  function row(id, label, t, limit, ok = true, what = '', origin = at.start) {
    const pass = t == null ? over || d.time > origin + limit ? false : null : !!(ok && origin && t >= origin && t <= origin + limit);
    const value = t == null ? 'Not done' : `${what}${Math.round(t)} s into the run${!ok ? ' — check the order or call' : ''}`;
    rows.push({ id: `em-${id}`, label, value, pass, at: t ?? null });
  }
  const from = d.fire ? 'detector' : 'contact';
  for (const [id, name, limit] of d.orders) {
    const after = id === 'alarm' && d.fire ? 'confirmed' : id === 'patch' ? 'sounded' : id === 'transfer' ? 'patched' : null;
    const order = after === 'confirmed' ? ' after confirmation' : after === 'sounded' ? ' after soundings' : after ? ' after patch holds' : '';
    row(id, `${name}${order} (guide: ${limit} s from ${from})`, at[id], limit, !after || at[id] >= at[after]);
  }
  const distress = d.fire || !!at.distress, start = distress ? at.distress : at.assessed;
  const alert = dsc.distress, urgency = dsc.tx.find((m) => m.category === 'urgency' && m.to === 'all');
  const tx = alert ?? urgency;
  const which = distress ? `DSC distress: ${d.mode}, after ${d.fire ? 'patrol report' : 'spread aft'}` : 'All-ships urgency after doors hold and soundings are in';
  const correct = distress ? alert && alert.nature === d.mode && alert.cancelledAt === null : !alert;
  row('radio', `${which} and master called (guide: within ${G.radio} s of report)`, tx?.at, G.radio,
    correct && tx?.at >= at.master && tx?.at >= start, alert ? `${alert.nature} distress, ` : 'Urgency, ', start);
  if (distress) row('voice', 'MAYDAY on 16 after DSC (guide: within 60 s)', alert?.maydayAt, 60, !!alert, '', alert?.at);
  if (d.flood) row('balance', 'Transfer stopped upright or at the tank limit (guide: within 120 s)', at.stopped, 120,
    d.flood.list <= 0 || d.flood.shifted >= d.flood.reserve, `List ${d.flood.list.toFixed(1)}°, `, at.transfer);
  return rows;
}
