import test from 'node:test';
import assert from 'node:assert/strict';
import { createSatC, regionsFrom, elevation, fmtPos, satcIdentity, satcRows, lesId, egcPlan, SATC_GUIDE } from '../js/gmdss/satc.js';

const MARMARA = { lat: 41.1, lon: 29.06 }, AZORES = { lat: 38.5, lon: -30 };

/** A terminal and a clock to run it by (1 s steps, the GNSS fixed where she is). */
function rig(o = {}) {
  let t = 0;
  const events = [];
  const at = o.at ?? MARMARA;
  const sat = createSatC({ seed: 7, at, drill: true, record: { event: (time, kind, text) => events.push({ time, kind, text }) }, clock: () => t, ...o });
  const run = (s) => { for (let i = 0; i < s; i++) { t += 1; sat.step(1, { ...at, cog: 10, sog: 8 }); } };
  return { sat, run, events, now: () => t };
}

test('geostationary elevations: from Istanbul only EMEA (Alphasat 25°E) is in view; by the Azores AOR-E is highest', () => {
  const m = regionsFrom(MARMARA.lat, MARMARA.lon);
  assert.equal(m[0].label, 'EMEA');
  assert.ok(m[0].elevation > 40 && m[0].elevation < 45, `${m[0].elevation}`);
  assert.ok(m.slice(1).every((r) => r.elevation < SATC_GUIDE.minElevationDeg));
  const a = regionsFrom(AZORES.lat, AZORES.lon);
  assert.deepEqual(a.map((r) => r.label), ['AORE', 'EMEA', 'AMER', 'APAC']);
  // Straight under the satellite it is overhead; 81.3° of arc away, on the horizon.
  assert.ok(Math.abs(elevation(0, 25, 25) - 90) < 1e-9);
  assert.ok(Math.abs(elevation(0, 25 + 81.3, 25)) < 0.1);
});

test('LES IDs, positions and the ship\'s identity read as a terminal prints them', () => {
  assert.equal(lesId('IOR', 12), '312');
  assert.equal(lesId('AORW', 2), '002');
  assert.equal(fmtPos(41.0532, 29.045), '41-03.2N 029-02.7E');
  assert.equal(fmtPos(-0.5, -30.25), '00-30.0S 030-15.0W');
  const id = satcIdentity(7);
  const digits = [...id.imo.slice(0, 6)].reduce((a, d, i) => a + Number(d) * (7 - i), 0) % 10;
  assert.equal(Number(id.imo[6]), digits, 'IMO check digit');
  assert.match(id.imn, /^4\d{8}$/);
});

test('the drill: logged in to a region out of view, no sync, nothing goes until she logs in to one in view', () => {
  const { sat, run } = rig();
  run(5);
  assert.equal(sat.region, 'AORE');
  assert.equal(sat.sync, false);
  assert.equal(sat.send({ to: 'company', text: 'hello' }), null);
  assert.equal(sat.startPv(), false);
  sat.loginTo('POR');
  run(SATC_GUIDE.loginS + 1);
  assert.equal(sat.login, 'loggedOut', 'APAC is below the horizon: the log-in fails');
  sat.loginTo('IOR');
  run(SATC_GUIDE.loginS + 1);
  assert.equal(sat.sync, true);
  assert.equal(sat.les, '302');
});

test('position report, PV test, EGC and the distress relay\'s alarm, graded in the debrief', () => {
  const { sat, run } = rig();
  sat.loginTo('IOR');
  run(SATC_GUIDE.loginS + 1);
  const m = sat.send({ to: 'company', text: sat.posrepText(), kind: 'posrep' });
  assert.ok(sat.posrepRight(m));
  assert.equal(sat.startPv(), true);
  run(SATC_GUIDE.pvS + 5);
  assert.equal(m.state, 'delivered');
  assert.equal(sat.pv.result, 'pass');
  run(800);
  assert.deepEqual(sat.egc.map((e) => e.priority), ['safety', 'safety', 'distress']);
  assert.equal(sat.alarm, true);
  const relay = sat.egc[2];
  assert.match(relay.text, /DISTRESS RELAY.*MRCC ANKARA/);
  // The alarm answered at once, then every message read.
  sat.ack();
  for (const e of sat.egc) sat.read(e.uid);
  assert.equal(sat.alarm, false);
  const rows = Object.fromEntries(satcRows(sat, { over: true, time: 2000 }).map((r) => [r.id, r]));
  assert.equal(rows['satc-login'].pass, true);
  assert.equal(rows['satc-posrep'].pass, true);
  assert.equal(rows['satc-pv'].pass, true);
  assert.equal(rows['satc-egc'].pass, true);
  assert.equal(rows['satc-relay'].pass, false, 'answered long after the guide');
  assert.equal(rows['satc-false-alert'], undefined);
});

test('a position report from the wrong place is not the task done', () => {
  const { sat, run } = rig();
  sat.loginTo('IOR');
  run(SATC_GUIDE.loginS + 1);
  const m = sat.send({ to: 'company', text: sat.posrepText().replace(/41-06\.0N/, '41-16.0N'), kind: 'posrep' });
  assert.equal(sat.posrepRight(m), false);
  run(300);
  assert.equal(sat.tasks.find((t) => t.id === 'posrep').ok, false);
});

test('a false distress alert: acknowledged by the LES, then cancelled through the same LES (IMO A.814(19))', () => {
  const { sat, run } = rig({ drill: false });
  run(2);
  assert.equal(sat.sync, true, 'set up: logged in to the best region');
  assert.equal(sat.sendDistress('fire'), true);
  run(SATC_GUIDE.alertAckS + 1);
  assert.ok(sat.distress.ackAt !== null);
  let rows = satcRows(sat, { over: false, time: 60 });
  assert.equal(rows.find((r) => r.id === 'satc-false-alert').pass, null);
  sat.setLes(12);
  sat.send({ to: 'rcc', text: sat.cancelText() });
  assert.match(sat.cancelText(), /CANCEL MY INMARSAT-C DISTRESS ALERT OF \d{4} UTC/);
  rows = satcRows(sat, { over: true, time: 120 });
  const r = rows.find((x) => x.id === 'satc-false-alert');
  assert.equal(r.pass, false, 'through another LES');
  assert.match(r.value, /another LES/);
});

test('EGC traffic follows the waters: NAVAREA III and MRCC Ankara in Marmara, NAVAREA II and MRCC Delgada by the Azores', () => {
  const m = egcPlan(MARMARA.lat, MARMARA.lon, { drill: true });
  assert.equal(m.nav, 'NAVAREA III');
  assert.equal(m.mrcc, 'MRCC ANKARA');
  const a = egcPlan(AZORES.lat, AZORES.lon, { drill: true });
  assert.equal(a.nav, 'NAVAREA II');
  assert.equal(a.mrcc, 'MRCC DELGADA');
  assert.equal(egcPlan(AZORES.lat, AZORES.lon).list.length, 2, 'no distress relay outside the drill');
});
