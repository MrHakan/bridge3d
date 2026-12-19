import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession, SESSION_DEFAULTS } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';
import { createFaults } from '../js/faults.js';
import { rudderRate, mulberry32 } from '../js/colreg/sim-core.js';
import { createEmergencySteering, emsteerRows, emsteerTask, rudderWords, phoneLine, EMSTEER_GUIDE, ES_ORDERS } from '../js/emergency-steering.js';

const G = EMSTEER_GUIDE;
const DT = 0.25;

/** A drill on a ship of her own (no hull model): the faults move her rudder, the drill steps after. */
function rig({ seed = 11, guide = { ...G } } = {}) {
  const own = { e: 0, n: 0, heading: 10, speed: 7, rot: 0, rudder: 0, helm: 0, telegraph: 3, engine: 0.8, spec: { L: 200, name: 'Own' }, gyroErr: 0 };
  const steering = { mode: 'hand', tiller: 0 };
  const notes = [];
  const faults = createFaults(own, { steering, note: (t) => notes.push(t) });
  const record = { events: [], event(at, kind, text) { this.events.push({ at, kind, text }); } };
  const e = createEmergencySteering({ drill: true, rng: mulberry32(seed), guide, utc0: 9.5 * 3600, record });
  const r = { own, steering, faults, e, notes, record, time: 0, guide };
  r.tick = () => {
    faults.mark();
    // The bridge's own move this step (HAND: the helm order; NFU: the tiller), as the steering's step makes it.
    if (steering.mode === 'nfu') own.rudder += steering.tiller * rudderRate(own.spec.L) * DT;
    faults.before(DT);
    if (own.helm != null) own.rudder += Math.max(-rudderRate(own.spec.L) * DT, Math.min(rudderRate(own.spec.L) * DT, own.helm - own.rudder));
    faults.after(DT);
    r.time += DT;
    e.step(r.time, { faults, own, steering, dt: DT });
  };
  r.until = (c, max = 3600) => { const end = r.time + max; while (!c() && r.time < end) r.tick(); assert.ok(c(), `not by ${r.time}`); };
  r.run = (s) => { const end = r.time + s; while (r.time < end - 1e-9) r.tick(); };
  return r;
}
const last = (e, from) => e.phone.filter((p) => p.from === from).at(-1)?.text;

test('emergency steering: the rudder in words', () => {
  assert.equal(rudderWords(0.3), 'midships');
  assert.equal(rudderWords(10), 'starboard ten');
  assert.equal(rudderWords(-23), 'port twenty-three');
  assert.equal(rudderWords(-35), 'hard a-port');
  assert.equal(ES_ORDERS.s10.angle, 10);
  assert.deepEqual(emsteerRows(createEmergencySteering()), []);
  assert.equal(emsteerTask(createEmergencySteering()), '');
});

test('emergency steering drill: the failure, the man aft, orders repeated back, the rudder at the pump rate, restored and logged', () => {
  const r = rig();
  const { e, own, faults, steering } = r;
  assert.ok(e.failAt >= G.failMinS && e.failAt <= G.failMaxS, String(e.failAt));
  assert.equal(e.order(10, 's10'), null, 'nothing to order before the failure');
  own.helm = -5;
  r.until(() => e.failedAt !== null);
  assert.equal(faults.steering.nfu, false);
  assert.match(r.notes.at(-1), /no control from the bridge, HAND, AUTO and NFU/);
  // Nothing on the bridge moves the rudder: HAND, and NFU either.
  const held = own.rudder;
  own.helm = 20;
  r.run(5);
  steering.mode = 'nfu'; steering.tiller = 1;
  r.run(5);
  assert.ok(Math.abs(own.rudder - held) < 1e-9, `${held} → ${own.rudder}`);
  assert.equal(e.nfuAt !== null, true, 'NFU tried');
  steering.mode = 'hand'; steering.tiller = 0;
  assert.equal(e.noteTime(r.time), true);
  assert.equal(e.noteTime(r.time), false, 'once');
  e.announce(r.time);
  e.otherSystem(r.time);
  assert.match(e.phone.at(-1).text, /No\. 2 selected on the bridge: the rudder does not answer/);
  // No one aft yet: the telephone rings out.
  assert.equal(e.order(r.time, 's10'), null);
  assert.match(e.phone.at(-1).text, /nobody is there/);
  assert.equal(e.orders.length, 0);
  assert.match(e.next, /^Send a man/);
  const sent = r.time;
  assert.equal(e.send(sent), true);
  r.until(() => e.onStationAt !== null);
  assert.ok(e.onStationAt - sent >= G.aftMinS && e.onStationAt - sent <= G.aftMaxS);
  assert.equal(last(e, 'aft'), 'Steering gear room, on station, sir. Changing over to local control.');
  // Before the change-over, he asks her to wait.
  const early = e.order(r.time, 'p5');
  r.run(G.phoneMaxS + 0.5);
  assert.equal(early.repeatAt !== null, true);
  assert.equal(last(e, 'aft'), 'Not on local control yet, sir. Wait one.');
  r.until(() => e.localAt !== null);
  assert.ok(e.localAt - e.onStationAt >= G.changeMinS && e.localAt - e.onStationAt <= G.changeMaxS);
  assert.equal(last(e, 'aft'), 'Steering gear room, local control, ready.');
  assert.equal(e.switch, 'local');
  // Starboard ten: repeated back after the line's delay, then the rudder goes there at the pumps' rate.
  const o = e.order(r.time, 's10');
  assert.equal(o.line, 'ok');
  assert.equal(e.phone.at(-1).text, 'Starboard ten.');
  r.until(() => o.repeatAt !== null, 10);
  assert.ok(o.repeatAt - o.at >= G.phoneMinS - 1e-9 && o.repeatAt - o.at <= G.phoneMaxS + 1e-9, String(o.repeatAt - o.at));
  assert.equal(last(e, 'aft'), 'Starboard ten, sir.');
  const r0 = own.rudder, t0 = r.time;
  r.until(() => o.reportAt !== null, 30);
  assert.equal(last(e, 'aft'), 'Rudder starboard ten, sir.');
  const rate = (own.rudder - r0) / (r.time - t0);
  assert.ok(Math.abs(rate - rudderRate(200)) < 0.6, `rate ${rate}`);
  r.run(5);
  assert.ok(Math.abs(own.rudder - 10) < 1e-6);
  assert.equal(own.helm, 20, 'the bridge keeps its order; the rudder is aft\'s');
  // With one pump stopped, half the rate.
  faults.setPump(1, false);
  const p = e.order(r.time, 'p10');
  r.until(() => p.repeatAt !== null, 10);
  const r1 = own.rudder, t1 = r.time;
  r.run(2);
  assert.ok(Math.abs((r1 - own.rudder) / (r.time - t1) - rudderRate(200) / 2) < 0.2);
  faults.setPump(1, true);
  r.until(() => p.reportAt !== null, 30);
  assert.equal(last(e, 'aft'), 'Rudder port ten, sir.');
  // The line loses an order: nothing comes back and nothing moves; she gives it again.
  r.guide.lostShare = 1;
  const lost = e.order(r.time, 'mid');
  assert.equal(lost.line, 'lost');
  r.run(G.phoneMaxS + 1);
  assert.equal(lost.repeatAt, null);
  assert.ok(Math.abs(own.rudder + 10) < 1e-6, 'still port ten');
  r.guide.lostShare = 0;
  const again = e.order(r.time, 'mid');
  r.until(() => again.reportAt !== null, 30);
  assert.equal(last(e, 'aft'), 'Rudder midships, sir.');
  // A course not given clearly is asked for again; a course given he steers by the gyro repeater aft.
  const unclear = e.order(r.time, 'course', NaN);
  assert.equal(unclear.line, 'query');
  r.run(G.phoneMaxS + 0.5);
  assert.equal(last(e, 'aft'), 'Say again the course, sir?');
  const c = e.order(r.time, 'course', 45);
  r.until(() => c.repeatAt !== null, 10);
  assert.equal(last(e, 'aft'), 'Steer 045, sir.');
  r.run(2);
  assert.ok(own.rudder > 5, `he puts the rudder to starboard for 045: ${own.rudder}`);
  // The alternative power supply.
  const em = e.order(r.time, 'emerg');
  r.until(() => e.altAt !== null, 30);
  assert.equal(em.line, 'ok');
  assert.equal(e.supply[1], 'emergency');
  // Change-over asked for before the fault is cleared: he stays on local control.
  const early2 = e.order(r.time, 'bridge');
  r.until(() => early2.repeatAt !== null, 10);
  assert.match(last(e, 'aft'), /not cleared the fault yet/);
  assert.equal(e.switch, 'local');
  assert.equal(e.log(r.time), false, 'not logged before bridge control');
  // Kept on local control long enough: the engine room finds it.
  r.until(() => e.restoredAt !== null, G.keepMaxS + 10);
  assert.ok(e.restoredAt - e.localAt <= G.keepMaxS + 1 && e.restoredAt - e.localAt >= G.keepMinS - 1);
  assert.equal(faults.steering, null);
  assert.match(last(e, 'engine'), /^Bridge, engine room: we found it, .+\. Bridge steering control is ready\.$/);
  assert.equal(e.switch, 'local', 'still steered from aft until the change-over');
  const b = e.order(r.time, 'bridge');
  r.until(() => e.bridgeAt !== null, 60);
  assert.equal(b.line, 'ok');
  assert.equal(faults.local, null);
  assert.equal(e.supply[1], 'main');
  assert.equal(last(e, 'aft'), 'Change-over switch at bridge control, sir. The bridge has the steering.');
  // HAND answers again, then AUTO.
  steering.mode = 'hand'; own.helm = own.rudder + 8;
  r.run(6);
  assert.notEqual(e.handAt, null);
  steering.mode = 'auto';
  r.run(G.autoS + 1);
  assert.notEqual(e.autoAt, null);
  assert.equal(e.log(r.time), true);
  assert.equal(e.state, 'done');
  const entry = r.record.events.find((x) => x.text.startsWith('Log: emergency steering drill (SOLAS V/26.4)'));
  assert.ok(entry, 'the log entry');
  assert.match(entry.text, /a man sent aft \+\d\d:\d\d, local control \+\d\d:\d\d; \d+ orders by telephone; fault: .+; bridge control \+\d\d:\d\d; HAND tested, AUTO tested\.$/);
  // Every telephone line is in her record, as said.
  assert.ok(r.record.events.some((x) => x.text === 'Telephone, steering gear room: "Starboard ten, sir."'));
  assert.match(phoneLine(e.phone.find((x) => x.from === 'aft'), 9.5 * 3600), /^\d\d:\d\d:\d\d Steering gear room: /);
  const rows = emsteerRows(e, { over: true });
  assert.deepEqual(rows.map((x) => [x.id, x.pass]), [
    ['emsteer-noted', true], ['emsteer-tried', true], ['emsteer-sent', true], ['emsteer-orders', true],
    ['emsteer-track', null], ['emsteer-safe', true], ['emsteer-power', true], ['emsteer-back', true]
  ]);
  assert.match(rows[3].value, /^10 orders, 8 repeated back; 2 not \(1 lost on the line, 1 asked for again\)$/);
});

test('emergency steering drill: an order not repeated back and not given again is debriefed', () => {
  const r = rig({ seed: 3 });
  const { e } = r;
  r.until(() => e.failedAt !== null);
  e.send(r.time);
  r.until(() => e.localAt !== null);
  const first = e.order(r.time, 'p10');
  r.until(() => first.reportAt !== null, 30);
  r.guide.lostShare = 1;
  const lost = e.order(r.time, 's20');
  r.run(G.againS + 5);
  r.guide.lostShare = 0;
  e.order(r.time, 's20');
  const row = emsteerRows(e).find((x) => x.id === 'emsteer-orders');
  assert.equal(row.pass, false);
  assert.match(row.value, /1 not given again in time \("Starboard twenty" at \+\d\d:\d\d\)/);
  assert.equal(row.at, lost.at);
  // Sent aft at once, nothing tried first, nothing noted.
  const rows = emsteerRows(e, { over: true });
  assert.equal(rows.find((x) => x.id === 'emsteer-tried').pass, false);
  assert.equal(rows.find((x) => x.id === 'emsteer-noted').pass, false);
});

const sea = await loadArea('imazu');

test('emergency steering drill in a session: the bridge loses the rudder, the man aft steers her course by the gyro', () => {
  const s = createSession(sea, { seed: 5, emsteer: 'drill' });
  const e = s.emsteer;
  assert.equal(SESSION_DEFAULTS.emsteer, 'off');
  assert.equal(e.drill, true);
  assert.match(briefing(s).tasks.join(' '), /Emergency steering drill \(SOLAS V\/26\.4\)/);
  s.traffic.ships.length = 0;
  const until = (c, max = 3600) => { const end = s.time + max; while (!c() && s.time < end && !s.result) s.step(); assert.ok(c(), s.result?.text ?? `not by ${s.time}`); };
  until(() => e.failedAt !== null);
  assert.equal(e.failedAt, e.failAt);
  assert.deepEqual(s.faults.active, ['steering']);
  // The bridge's NFU does nothing.
  const r0 = s.own.rudder;
  s.steering.setMode('nfu'); s.steering.tiller = 1;
  for (let i = 0; i < 20; i++) s.step();
  assert.ok(Math.abs(s.own.rudder - r0) < 1e-9);
  s.steering.tiller = 0;
  assert.ok(s.record.events.some((x) => /no control from the bridge/.test(x.text)));
  e.noteTime(s.time); e.announce(s.time); e.otherSystem(s.time);
  e.send(s.time);
  until(() => e.localAt !== null);
  const h0 = s.sensors().hdg, want = Math.round(h0 + 40) % 360;
  const o = e.order(s.time, 'course', want);
  until(() => e.steer?.on === true, 600);
  assert.equal(o.repeatAt !== null, true);
  // On course by the gyro, and he keeps her there.
  for (let i = 0; i < 4 * 120; i++) s.step();
  const off = ((s.sensors().hdg - want + 540) % 360) - 180;
  assert.ok(Math.abs(off) < 3, `heading ${s.sensors().hdg} for ${want}`);
  assert.match(e.phone.map((p) => p.text).join('\n'), new RegExp(`Steady on ${String(want).padStart(3, '0')}, sir\\.`));
  const rows = assess(s).filter((x) => x.id.startsWith('emsteer-'));
  assert.equal(rows.length, 8);
  assert.equal(rows.find((x) => x.id === 'emsteer-sent').pass, true);
  assert.match(rows.find((x) => x.id === 'emsteer-track').value, /heading up to \d+° off \d{3}°/);
});

test('emergency steering drill: nobody sent aft is debriefed as such', () => {
  const s = createSession(sea, { seed: 9, emsteer: 'drill' });
  const e = s.emsteer;
  s.traffic.ships.length = 0;
  const end = s.time + G.failMaxS + G.engineerMaxS + 30;
  while (e.restoredAt === null && s.time < end && !s.result) s.step();
  assert.notEqual(e.restoredAt, null, s.result?.text);
  assert.ok(e.restoredAt - e.failedAt >= G.engineerMinS - 1 && e.restoredAt - e.failedAt <= G.engineerMaxS + 1);
  assert.equal(s.faults.steering, null);
  assert.equal(e.order(s.time, 's10'), null, 'nobody there to take it');
  s.result = { kind: 'ended', text: 'Ended.', time: s.time };
  const rows = emsteerRows(e, { over: true, result: s.result });
  const by = Object.fromEntries(rows.map((x) => [x.id, x]));
  assert.equal(by['emsteer-sent'].pass, false);
  assert.match(by['emsteer-sent'].value, /^Nobody sent to the steering gear room/);
  assert.equal(by['emsteer-orders'].pass, false);
  assert.equal(by['emsteer-orders'].value, 'No orders: nobody had local control aft');
  assert.equal(by['emsteer-noted'].pass, false);
  assert.equal(by['emsteer-back'].pass, false);
  assert.match(by['emsteer-back'].value, /change-over not needed; HAND not tested, AUTO not tested; not logged$/);
});

test('emergency steering drill: same seed, same drill; not with the steering gear test, in familiarisation or by default', () => {
  const a = createEmergencySteering({ drill: true, rng: mulberry32(7) }), b = createEmergencySteering({ drill: true, rng: mulberry32(7) });
  assert.equal(a.failAt, b.failAt);
  assert.equal(createSession(sea, { seed: 5 }).emsteer.drill, false);
  assert.equal(createSession(sea, { seed: 5, emsteer: 'drill', steer: 'test' }).emsteer.drill, false);
  assert.equal(createSession(sea, { seed: 5, emsteer: 'drill', familiarise: true }).emsteer.drill, false);
});
