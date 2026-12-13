// VTS reporting (js/vts.js): the Turkish Straits VTS sectors and the reports she gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vtsSector, createVts, vtsRows, vtsTask, VTS_GUIDE, VTS_AREAS } from '../js/vts.js';
import { createDsc } from '../js/gmdss/dsc.js';

test('the sectors of the Istanbul and Çanakkale VTS, north to south', () => {
  const at = (area, lat, lon) => vtsSector(area, lat, lon)?.name;
  // Istanbul Strait: the Black Sea entrance, Kandilli down to the bridge, Kadıköy, the Marmara approach.
  assert.equal(at('istanbul', 41.23, 29.12), 'TURKELI');
  assert.equal(at('istanbul', 41.19, 29.09), 'TURKELI');      // north of Anadolu Kavağı–Dikilitaş
  assert.equal(at('istanbul', 41.165, 29.075), 'KANDILLI');   // south of it
  assert.equal(at('istanbul', 41.08, 29.06), 'KANDILLI');
  assert.equal(at('istanbul', 41.052, 29.036), 'KANDILLI');   // just north of the 15 July Martyrs' Bridge
  assert.equal(at('istanbul', 41.040, 29.026), 'KADIKOY');    // just south of it
  assert.equal(at('istanbul', 41.02, 28.98), 'KADIKOY');      // off Sarayburnu
  assert.equal(at('istanbul', 40.95, 29.00), 'KADIKOY');
  assert.equal(at('istanbul', 40.80, 29.00), 'MARMARA');
  assert.equal(at('istanbul', 40.93, 28.70), 'MARMARA');      // west of the limit's last leg
  // Çanakkale Strait: Gelibolu, Nara, Kumkale.
  assert.equal(at('canakkale', 40.40, 26.70), 'GELIBOLU');
  assert.equal(at('canakkale', 40.25, 26.45), 'NARA');
  assert.equal(at('canakkale', 40.12, 26.38), 'NARA');
  assert.equal(at('canakkale', 40.03, 26.24), 'KUMKALE');
  assert.equal(vtsSector('fictional', 40, 26), null);
  assert.deepEqual([...VTS_AREAS], ['istanbul', 'canakkale']);
});

function rig({ lat = 41.08, lon = 29.06, mode = 'reports', area = 'istanbul' } = {}) {
  let time = 0, over = false;
  const clock = () => time;
  const dsc = createDsc({ seed: 3, at: { lat, lon }, areaId: area, clock, over: () => over });
  const vts = createVts({ areaId: area, mode, at: { lat, lon }, dsc, seed: 3, clock, over: () => over });
  const pos = { lat, lon };
  const run = (s) => { const end = time + s; while (time < end) { time += 0.5; dsc.step(0.5, pos); vts?.step(0.5, pos); } };
  return { dsc, vts, pos, run, end: () => { over = true; }, get time() { return time; } };
}

test('off, outside the straits or without the drill, there is no VTS', () => {
  assert.equal(rig({ mode: 'off' }).vts, null);
  assert.equal(rig({ area: 'fictional', lat: 40, lon: -20 }).vts, null);
  assert.deepEqual(vtsRows(null), []);
  assert.equal(vtsTask(null), '');
});

test('a call point report on the sector\'s channel, answered there; the next sector after the bridge', () => {
  const r = rig();
  assert.equal(r.vts.sector.name, 'KANDILLI');
  assert.match(vtsTask(r.vts), /SECTOR KANDILLI, working channel 12/);
  // The handset's ready text names the sector, her name and call sign.
  const tpl = r.dsc.templates().vts;
  assert.match(tpl, new RegExp(`^SECTOR KANDILLI SECTOR KANDILLI, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}\\. CALL POINT REPORT, POSITION `));
  r.run(30);
  assert.ok(r.dsc.setChannel(12));
  r.dsc.transmit(tpl);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /SECTOR KANDILLI\. ROGER, REPORT RECEIVED\. KEEP LISTENING WATCH ON CHANNEL 12/);
  assert.equal(r.dsc.rtLog.at(-1).from, 'SECTOR KANDILLI');
  let rows = vtsRows(r.vts, { time: r.time });
  assert.equal(rows[0].pass, true);
  assert.match(rows[0].value, /^Reported after 30 s$/);
  // Under the bridge into Kadıköy: a report on the old sector's channel is sent on to the new one.
  r.pos.lat = 41.03; r.pos.lon = 29.01;
  r.run(10);
  assert.equal(r.vts.sector.name, 'KADIKOY');
  r.dsc.transmit(`SECTOR KANDILLI, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}. PASSING THE BRIDGE. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /YOU ARE IN SECTOR KADIKOY\. CALL SECTOR KADIKOY ON CHANNEL 13/);
  rows = vtsRows(r.vts, { time: r.time });
  assert.equal(rows[1].pass, null, 'still within the time');
  assert.match(rows[1].value, /1 call on another sector's channel/);
  // Past the 3 minutes: failed.
  r.run(VTS_GUIDE.reportS);
  rows = vtsRows(r.vts, { time: r.time });
  assert.equal(rows[1].pass, false);
  assert.match(rows[1].value, /^Not reported; 1 call/);
});

test('a report without the call sign or MMSI, a late one, and the listening watch', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.run(VTS_GUIDE.reportS + 10);
  r.dsc.transmit(`SECTOR KANDILLI, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(600);
  r.dsc.setChannel(16);
  r.run(120);
  r.end();
  const rows = vtsRows(r.vts, { over: true, time: r.time });
  assert.equal(rows[0].pass, false);
  assert.match(rows[0].value, /^Reported after 19\d s, without her call sign or MMSI$/);
  const watch = rows.find((x) => x.id === 'vts-watch');
  // On 12 from when the report was due (190 s + 600 s), then 120 s on 16: about 85 %.
  assert.equal(watch.pass, false);
  assert.match(watch.value, /^8\d % of 1[0-5]:\d\d$/);
});

test('the watch kept and a report made in time pass; nothing said before the time is not failed', () => {
  const r = rig({ area: 'canakkale', lat: 40.25, lon: 26.45 });
  assert.equal(r.vts.sector.name, 'NARA');
  r.dsc.setChannel(12);
  r.dsc.transmit(r.dsc.templates().vts);
  r.run(400);
  r.pos.lat = 40.03; r.pos.lon = 26.24;
  r.run(60);
  r.end();
  const rows = vtsRows(r.vts, { over: true, time: r.time });
  assert.deepEqual(rows.map((x) => x.id), ['vts-report-1', 'vts-report-2', 'vts-watch']);
  assert.equal(rows[0].pass, true);
  assert.equal(rows[1].pass, null, 'the run ended before the report was due');
  assert.match(rows[1].value, /^The run ended before the report was due$/);
  // 400 s on 12 in Nara, then 60 s in Kumkale (channel 13) still on 12.
  assert.equal(rows[2].pass, false);
  assert.match(rows[2].value, /^87 % of 07:4\d$/);
});
