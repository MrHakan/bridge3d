import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';
import {
  createNavtex, stationsFrom, lastSlot, navtexRows, NAVTEX_GUIDE, NAVTEX_LOCKED, NAVTEX_STATIONS
} from '../js/gmdss/navtex.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const MARMARA = { lat: 41.1, lon: 29.06 };

test('NAVTEX stations: from the Bosphorus Istanbul (D) first, Varna and Limnos in range; the fictional strait hears only its own', () => {
  const m = stationsFrom(MARMARA.lat, MARMARA.lon);
  assert.equal(m[0].id, 'D');
  assert.ok(m[0].distNm < 10);
  assert.ok(['J', 'L', 'I', 'E', 'F'].every((id) => m.some((s) => s.id === id)));
  assert.deepEqual(stationsFrom(38.5, -30, { fictional: true }).map((s) => s.id), ['X']);
  // Istanbul's slots: 00:30 and every 4 h; at 09:30 the last was 08:30.
  const d = NAVTEX_STATIONS.find((s) => s.id === 'D');
  assert.equal(lastSlot(d, 9.5 * 3600), 8.5 * 3600);
  assert.equal(lastSlot(d, 0.25 * 3600), -3.5 * 3600);
});

test('the receiver: messages framed ZCZC … NNNN, A/B/D/L cannot be rejected, a station rejected drops its messages, a SAR message sounds the alarm', () => {
  let t = 0;
  const events = [];
  const nav = createNavtex({
    seed: 7, mode: 'warning', at: MARMARA, areaId: 'istanbul', waters: 'ISTANBUL STRAIT',
    hazard: { e: 0, n: 3000 }, record: { event: (time, kind, text) => events.push({ time, kind, text }) }, clock: () => t
  });
  // Received before the run: the last broadcast's forecast and warning, stored, not read.
  assert.deepEqual(nav.messages.map((m) => m.kind).sort(), ['far', 'forecast']);
  assert.ok(nav.messages.every((m) => m.stored && m.readAt === null && m.at < 0));
  const f = nav.frame(nav.messages[0]);
  assert.match(f, /^ZCZC D[AE]\d\d\n\d{4} UTC\nNAVTEX ISTANBUL\n/);
  assert.match(f, /\nNNNN$/);
  for (const l of NAVTEX_LOCKED) assert.equal(nav.toggleSubject(l), false);
  assert.equal(nav.toggleSubject('E'), true);
  assert.equal(nav.accept.subjects.has('E'), false);
  // Rejecting Istanbul: the container warning is not printed.
  nav.toggleStation('D');
  const run = (s) => { for (let i = 0; i < s; i++) { t += 1; nav.step(1, {}); } };
  run(200);
  assert.ok(!nav.messages.some((m) => m.kind === 'container'));
  assert.ok(nav.rejected.some((r) => r.kind === 'container'));
  assert.match(navtexRows(nav, { over: true, time: t }).find((r) => r.id === 'navtex-read').value, /Rejected/);
  // Istanbul taken back: the SAR message comes in.
  nav.toggleStation('D');
  for (let i = 0; i < 900 && !nav.alarm; i++) run(1);
  const sar = nav.messages.find((m) => m.subject === 'D');
  assert.ok(sar, 'the SAR message is received');
  assert.equal(sar.id, 'DD00');
  assert.equal(nav.alarm, true);
  assert.ok(events.some((e) => e.kind === 'warning' && /SAR message DD00/.test(e.text)));
  t += 30;
  // Silenced from the alert list: answered, still unread.
  assert.equal(nav.ack(), true);
  assert.equal(nav.alarm, true);
  assert.equal(nav.alarmAck, true);
  nav.read(sar.uid);
  assert.equal(nav.alarm, false);
  assert.equal(sar.ackAt, t);
  const row = navtexRows(nav, { over: true, time: t }).find((r) => r.id === 'navtex-sar');
  assert.equal(row.pass, true, row.value);
});

test('the run\'s warning: the container lies on her passage ahead, drifts with the current, and the debrief grades the read, the berth and a strike', () => {
  for (const id of ['istanbul', 'canakkale', 'fictional']) {
    const area = load(id);
    const s = createSession(area, { seed: 7, navtex: 'warning', density: 'light' });
    const n = s.navtex, h = n.hazard;
    assert.ok(h, `${id}: a container`);
    assert.ok(n.unlit?.name, `${id}: a light reported unlit`);
    const d = Math.hypot(h.e - s.own.e, h.n - s.own.n);
    assert.ok(d > 3000 && d < 8000, `${id}: ${Math.round(d)} m ahead`);
    // In navigable water.
    assert.ok(area.depthAt(h.e, h.n) > 10, `${id}: ${area.depthAt(h.e, h.n)} m`);
    const e0 = h.e, n0 = h.n;
    for (let i = 0; i < 4 * 60; i++) s.step();
    assert.ok(Math.hypot(h.e - e0, h.n - n0) > 5, `${id}: it drifts`);
    // Briefing.
    assert.match(briefing(s).tasks.join(' '), /NAVTEX watch/);
  }
  // Read in time, then put her on it: a strike.
  const s = createSession(load('istanbul'), { seed: 7, navtex: 'warning', density: 'light' });
  for (let i = 0; i < 4 * 130; i++) s.step();
  const warn = s.navtex.messages.find((m) => m.kind === 'container');
  assert.ok(warn);
  s.navtex.read(warn.uid);
  let rows = navtexRows(s.navtex, { over: false, time: s.time });
  assert.equal(rows.find((r) => r.id === 'navtex-read').pass, true);
  assert.equal(rows.find((r) => r.id === 'navtex-clear').pass, null);
  const h = s.navtex.hazard;
  s.own.e = h.e; s.own.n = h.n - 200; s.own.heading = 0;
  for (let i = 0; i < 4 * 120 && h.contactAt === null; i++) s.step();
  assert.notEqual(h.contactAt, null);
  const clear = assess(s).find((r) => r.id === 'navtex-clear');
  assert.equal(clear.pass, false);
  assert.match(clear.value, /Struck it/);
  assert.ok(s.record.events.some((e) => /drifting container/.test(e.text)));
});

test('passed clear: the berth is measured hull to container; the warning read too late fails', () => {
  let t = 0;
  const nav = createNavtex({ seed: 3, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, clock: () => t });
  nav.hazardDrift = 0;
  const own = { e: 260, n: -3000, heading: 0, spec: { L: 180, B: 30 } };
  const run = (s) => { for (let i = 0; i < s; i++) { t += 1; own.n += 5; nav.step(1, { own }); } };
  run(1000);
  const rows = navtexRows(nav, { over: true, time: t });
  const clear = rows.find((r) => r.id === 'navtex-clear');
  // 260 m off the centre line, half her beam and the box's 4 m: 241 m.
  assert.equal(Math.round(nav.hazard.minClear), 241);
  assert.equal(clear.pass, true, clear.value);
  assert.ok(nav.hazard.minClear >= NAVTEX_GUIDE.clearM);
  assert.equal(rows.find((r) => r.id === 'navtex-read').pass, false);
});

test('NAVTEX off: no container, no unlit light, no debrief rows; the routine broadcast is still on the receiver', () => {
  const s = createSession(load('istanbul'), { seed: 7, density: 'light' });
  assert.equal(s.navtex.drill, false);
  assert.equal(s.navtex.hazard, null);
  assert.equal(s.navtex.unlit, null);
  assert.ok(s.navtex.messages.length >= 2);
  assert.deepEqual(navtexRows(s.navtex, { over: true }), []);
});
