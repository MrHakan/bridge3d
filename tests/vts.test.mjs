// VTS reporting (js/vts.js): the Turkish Straits VTS sectors and the reports she gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vtsSector, vtsChannel, createVts, vtsRows, vtsTask, VTS_GUIDE, VTS_AREAS } from '../js/vts.js';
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
  assert.deepEqual([...VTS_AREAS], ['istanbul', 'canakkale', 'gibraltar', 'dover', 'singapore']);
});

function rig({ lat = 41.08, lon = 29.06, mode = 'reports', area = 'istanbul', dscMode = 'off' } = {}) {
  let time = 0, over = false;
  const clock = () => time;
  const dsc = createDsc({ seed: 3, mode: dscMode, at: { lat, lon }, areaId: area, clock, over: () => over, workCh: vtsChannel(area, lat, lon) ?? 12 });
  const vts = createVts({ areaId: area, mode, at: { lat, lon }, dsc, seed: 3, clock, over: () => over });
  const pos = { lat, lon };
  const run = (s) => { const end = time + s; while (time < end - 1e-9) { time += 0.5; dsc.step(0.5, pos); vts?.step(0.5, pos); } };
  // Along a track: a step at each point.
  const go = (...pts) => { for (const [a, b] of pts) { pos.lat = a; pos.lon = b; run(0.5); } };
  const report = () => dsc.transmit(dsc.templates().vts);
  return { dsc, vts, pos, run, go, report, end: () => { over = true; }, get time() { return time; } };
}
const rows = (r, over = false) => vtsRows(r.vts, { over, time: r.time });

test('off, outside the straits or without the drill, there is no VTS; the DSC drills start on the sector\'s channel', () => {
  assert.equal(rig({ mode: 'off' }).vts, null);
  assert.equal(rig({ area: 'fictional', lat: 40, lon: -20 }).vts, null);
  assert.deepEqual(vtsRows(null), []);
  assert.equal(vtsTask(null), '');
  assert.equal(rig({ dscMode: 'receive', lat: 41.03, lon: 29.01 }).dsc.channel, 13, 'Kadıköy works on 13');
  assert.equal(rig({ dscMode: 'false', area: 'canakkale', lat: 40.40, lon: 26.70 }).dsc.channel, 11, 'Gelibolu on 11');
});

test('the VHF set: channel 11, and what she sends goes to its listeners on every channel', () => {
  const { dsc } = rig({ mode: 'off' });
  const heard = [];
  dsc.listeners.push((m) => heard.push(m.ch));
  assert.ok(dsc.setChannel(11));
  dsc.transmit('TEST ONE');
  dsc.setChannel(16);
  dsc.transmit('TEST TWO');
  assert.deepEqual(heard, [11, 16]);
});

test('a call-up then the report: "go ahead", then "report received"; the call sign is not needed', () => {
  const r = rig();
  assert.equal(r.vts.sector.name, 'KANDILLI');
  assert.match(vtsTask(r.vts), /SECTOR KANDILLI, working channel 12.*her name and position/);
  assert.match(r.dsc.templates().vts, new RegExp(`^SECTOR KANDILLI SECTOR KANDILLI, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}\\. CALL POINT REPORT, POSITION 41°05'N 029°04'E\\. OVER\\.$`));
  r.run(30);
  r.dsc.setChannel(12);
  r.dsc.transmit(`SECTOR KANDILLI, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /THIS IS SECTOR KANDILLI\. GO AHEAD WITH YOUR POSITION\. OVER\./);
  assert.equal(rows(r)[0].pass, null, 'a call-up is no report, and no fail');
  r.dsc.transmit(`SECTOR KANDILLI, ${r.dsc.id.name}, CALL POINT REPORT, POSITION 41 04.8N 029 03.6E.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /SECTOR KANDILLI\. ROGER, REPORT RECEIVED\. KEEP LISTENING WATCH ON CHANNEL 12/);
  assert.equal(r.dsc.rtLog.at(-1).from, 'SECTOR KANDILLI');
  assert.equal(rows(r)[0].pass, true);
  assert.match(rows(r)[0].value, /^Reported after 50 s$/);
});

test('a position over 1 NM out, or the wrong sector named, is no report', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.dsc.transmit(`SECTOR KANDILLI, THIS IS ${r.dsc.id.name}, POSITION 41 10.0N 029 10.0E. OVER.`);
  r.dsc.transmit(`SECTOR KADIKOY, THIS IS ${r.dsc.id.name}, POSITION 41 04.8N 029 03.6E. OVER.`);
  r.run(30);
  assert.equal(r.vts.visits[0].reportAt, null);
  const replies = r.dsc.rtLog.filter((m) => !m.own).map((m) => m.text).join(' | ');
  assert.match(replies, /GO AHEAD WITH YOUR POSITION/);
  assert.match(replies, /THIS IS SECTOR KANDILLI\. GO AHEAD\. OVER\./);
  r.run(VTS_GUIDE.reportS);
  assert.equal(rows(r)[0].pass, false);
  assert.match(rows(r)[0].value, /^Not reported; 2 calls without her name and position$/);
});

test('under the bridge into Kadıköy: a call on the old channel is sent on; not reported in time, failed', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.report();
  r.go([41.05, 29.04], [41.03, 29.01]);
  assert.equal(r.vts.sector.name, 'KADIKOY');
  r.dsc.transmit(`SECTOR KANDILLI, THIS IS ${r.dsc.id.name}. PASSING THE BRIDGE. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /YOU ARE IN SECTOR KADIKOY\. CALL SECTOR KADIKOY ON CHANNEL 13/);
  assert.equal(rows(r)[1].pass, null, 'still within the time');
  r.run(VTS_GUIDE.reportS);
  assert.equal(rows(r)[1].pass, false);
  assert.match(rows(r)[1].value, /^Not reported; 1 on another sector's channel$/);
});

test('back across the limit before the report was due: the same visit goes on, no row left to fail', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.report();
  r.go([41.05, 29.04], [41.045, 29.03]);
  assert.equal(r.vts.sector.name, 'KADIKOY');
  r.run(20);
  r.go([41.05, 29.04], [41.06, 29.05]);
  assert.equal(r.vts.sector.name, 'KANDILLI');
  assert.equal(r.vts.visits.length, 1);
  assert.equal(r.vts.visits[0].leftAt, null);
  // North into Türkeli: a new visit.
  r.go([41.165, 29.075], [41.19, 29.09]);
  assert.equal(r.vts.sector.name, 'TURKELI');
  assert.deepEqual(r.vts.visits.map((v) => v.name), ['KANDILLI', 'TURKELI']);
});

test('a sector she left before its report was due is not failed', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.report();
  r.go([41.05, 29.04], [41.045, 29.03]);
  r.run(VTS_GUIDE.reportS + 30);
  r.go([41.05, 29.04], [41.06, 29.05]);    // back after the time: a visit of its own
  r.run(30);
  r.go([41.165, 29.075], [41.19, 29.09]);  // on into Türkeli within the time
  r.run(10);
  const rs = rows(r);
  assert.deepEqual(r.vts.visits.map((v) => v.name), ['KANDILLI', 'KADIKOY', 'KANDILLI', 'TURKELI']);
  assert.equal(rs[1].pass, false);
  assert.equal(rs[2].pass, null);
  assert.equal(rs[2].value, 'Left the sector before the report was due');
});

test('the sector changes where her track crosses a limit, not by a line drawn on across the land', () => {
  // West of the Gallipoli peninsula the Gelibolu–Nara limit, drawn on, would put her in Nara.
  assert.equal(vtsSector('canakkale', 40.30, 26.18).name, 'NARA');
  const r = rig({ area: 'canakkale', lat: 40.40, lon: 26.70 });
  r.go([40.35, 26.40], [40.30, 26.18]);
  assert.equal(r.vts.sector.name, 'GELIBOLU');
  // Down the strait she crosses both limits.
  const s = rig({ area: 'canakkale', lat: 40.40, lon: 26.70 });
  s.go([40.33, 26.64], [40.25, 26.45], [40.13, 26.38], [40.07, 26.33], [40.03, 26.24]);
  assert.deepEqual(s.vts.visits.map((v) => v.name), ['GELIBOLU', 'NARA', 'KUMKALE']);
});

test('the listening watch: not during the reporting time, nor on 16 with distress traffic; whole seconds', () => {
  const r = rig();
  r.dsc.setChannel(12);
  r.report();
  r.run(300);
  // Into Kadıköy, a minute on the old channel then on 13: within the reporting time, not counted.
  r.go([41.05, 29.04], [41.03, 29.01]);
  r.run(59);
  r.dsc.setChannel(13);
  r.report();
  r.run(119);
  // A distress alert of hers: on 16 for it, not counted.
  r.dsc.sendDistress('undesignated');
  r.dsc.setChannel(16);
  r.run(300);
  r.end();
  const w = rows(r, true).find((x) => x.id === 'vts-watch');
  assert.equal(w.pass, true);
  assert.match(w.value, /^100 % of 0[67]:\d\d$/);
  // 479.5 s reads 07:59, not 07:60.
  const q = rig();
  q.dsc.setChannel(12);
  q.report();
  q.run(479.5);
  q.end();
  assert.equal(rows(q, true).at(-1).value, '100 % of 07:59');
  const p = rig();
  p.dsc.setChannel(12);
  p.report();
  p.run(480);
  p.dsc.setChannel(16);
  p.run(60);
  p.end();
  assert.equal(rows(p, true).at(-1).value, '89 % of 09:00');
  assert.equal(rows(p, true).at(-1).pass, false);
});

test('a report not due before the run ended is not failed', () => {
  const r = rig({ area: 'canakkale', lat: 40.25, lon: 26.45 });
  assert.equal(r.vts.sector.name, 'NARA');
  r.dsc.setChannel(12);
  r.report();
  r.run(400);
  r.go([40.13, 26.38], [40.07, 26.33]);
  r.run(60);
  r.end();
  const rs = rows(r, true);
  assert.deepEqual(rs.map((x) => x.id), ['vts-report-1', 'vts-report-2', 'vts-watch']);
  assert.equal(rs[0].pass, true);
  assert.equal(rs[1].pass, null);
  assert.equal(rs[1].value, 'The run ended before the report was due');
});

test('GIBREP: no report west of 005°58′W; eastbound across it to Tangier on 69, westbound across 005°15′W to Tarifa on 10', () => {
  const at = (lat, lon) => vtsSector('gibraltar', lat, lon)?.name;
  assert.equal(at(35.886, -5.99), 'ATLANTIC');
  assert.equal(at(35.93, -5.70), 'TANGIER');
  assert.equal(at(36.00, -5.20), 'MEDITERRANEAN');
  assert.equal(vtsChannel('gibraltar', 35.886, -5.99), 69, 'she keeps the next station\'s channel');
  assert.equal(vtsChannel('istanbul', 41.03, 29.01), 13);
  assert.equal(vtsChannel('fictional', 40, -20), null);
  assert.equal(rig({ dscMode: 'receive', area: 'gibraltar', lat: 35.886, lon: -5.99 }).dsc.channel, 69, 'the DSC drills start on Tangier\'s channel');
  const r = rig({ area: 'gibraltar', lat: 35.886, lon: -5.99 });
  assert.deepEqual(r.vts.sectors.map((s) => [s.call, s.ch]), [['TANGIER TRAFFIC', 69], ['TARIFA TRAFFIC', 10]]);
  assert.equal(r.vts.visits.length, 0);
  assert.equal(r.dsc.templates().vts, '', 'nothing to report outside the area');
  assert.match(vtsTask(r.vts), /005°58′W, report to TANGIER TRAFFIC on channel 69.*TARIFA TRAFFIC on channel 10 at 005°15′W/);
  // A call before the area: told to report on entering it.
  r.dsc.setChannel(69);
  r.dsc.transmit(`TANGIER TRAFFIC, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /YOU ARE OUTSIDE THE GIBREP AREA\. REPORT ON ENTERING IT/);
  assert.equal(r.dsc.rtLog.at(-1).from, 'TANGIER TRAFFIC');
  // Across 005°58′W: a visit to Tangier Traffic; the report on 69.
  r.go([35.895, -5.95]);
  assert.equal(r.vts.sector.name, 'TANGIER');
  assert.match(r.dsc.templates().vts, new RegExp(`^TANGIER TRAFFIC TANGIER TRAFFIC, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}\\. GIBREP REPORT, POSITION 35°54'N 005°57'W\\. OVER\\.$`));
  // On Tarifa's channel she is sent to Tangier.
  r.dsc.setChannel(10);
  r.dsc.transmit(`TARIFA TRAFFIC, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /EASTBOUND, YOU REPORT TO TANGIER TRAFFIC\. CALL TANGIER TRAFFIC ON CHANNEL 69/);
  r.dsc.setChannel(69);
  r.report();
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /TANGIER TRAFFIC\. ROGER, REPORT RECEIVED\. KEEP LISTENING WATCH ON CHANNEL 69/);
  const rs = rows(r);
  assert.equal(rs[0].pass, true);
  assert.match(rs[0].label, /^GIBREP report to TANGIER TRAFFIC on channel 69 within 3 minutes of crossing 005°58′W/);
  assert.match(rs[0].value, /^Reported after \d+ s$/);
  assert.equal(r.vts.visits[0].elsewhere, 1);
  // Out past 005°15′W: the area left, no watch kept beyond it.
  r.run(300);
  r.go([36.0, -5.30], [36.0, -5.20]);
  assert.equal(r.vts.sector.name, 'MEDITERRANEAN');
  const total = r.vts.watch.total;
  r.run(120);
  assert.equal(r.vts.watch.total, total);
  r.end();
  assert.equal(rows(r, true).at(-1).pass, true);
  // Westbound, from the Mediterranean across 005°15′W: Tarifa Traffic on 10.
  const w = rig({ area: 'gibraltar', lat: 36.0, lon: -5.20 });
  w.go([36.0, -5.30]);
  assert.equal(w.vts.sector.name, 'TARIFA');
  assert.equal(w.vts.visits[0].call, 'TARIFA TRAFFIC');
  w.dsc.setChannel(10);
  w.report();
  w.run(20);
  assert.equal(w.dsc.rtLog.at(-1).from, 'TARIFA TRAFFIC');
  assert.match(rows(w)[0].label, /TARIFA TRAFFIC on channel 10 within 3 minutes of crossing 005°15′W/);
  assert.equal(rows(w)[0].pass, true);
});

test('CALDOVREP: south-west-bound across the North Foreland line to Dover Coastguard on 11, Gris Nez on 13 the other way', () => {
  const at = (lat, lon) => vtsSector('dover', lat, lon)?.name;
  assert.equal(at(51.33, 1.86), 'NORTH SEA');
  assert.equal(at(51.10, 1.60), 'DOVER');
  assert.equal(at(50.40, 0.40), 'ENGLISH CHANNEL');
  assert.equal(vtsChannel('dover', 51.33, 1.86), 11, 'outside the area: the station she reports to next');
  const r = rig({ area: 'dover', lat: 51.3125, lon: 1.835 });
  assert.deepEqual(r.vts.sectors.map((s) => [s.call, s.ch]), [['DOVER COASTGUARD', 11], ['GRIS NEZ TRAFFIC', 13]]);
  assert.match(vtsTask(r.vts), /^Report to CALDOVREP.*DOVER COASTGUARD on channel 11.*GRIS NEZ TRAFFIC on channel 13/);
  // Across the line: Dover Coastguard on 11; on Gris Nez's 13 she is sent to Dover.
  r.go([51.28, 1.80], [51.24, 1.75]);
  assert.equal(r.vts.sector.name, 'DOVER');
  r.dsc.setChannel(13);
  r.dsc.transmit(`GRIS NEZ TRAFFIC, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /SOUTH-WEST-BOUND, YOU REPORT TO DOVER COASTGUARD\. CALL DOVER COASTGUARD ON CHANNEL 11/);
  r.dsc.setChannel(11);
  assert.match(r.dsc.templates().vts, new RegExp(`^DOVER COASTGUARD DOVER COASTGUARD, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}\\. CALDOVREP REPORT, POSITION 51°14'N 001°45'E\\. OVER\\.$`));
  r.report();
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /DOVER COASTGUARD\. ROGER, REPORT RECEIVED\. KEEP LISTENING WATCH ON CHANNEL 11/);
  const rs = rows(r);
  assert.equal(rs[0].pass, true);
  assert.match(rs[0].label, /^CALDOVREP report to DOVER COASTGUARD on channel 11 within 3 minutes of crossing the North Foreland line/);
  // North-east-bound, from the Channel across the Royal Sovereign line: Gris Nez Traffic on 13.
  const n = rig({ area: 'dover', lat: 50.45, lon: 0.70 });
  n.go([50.62, 0.90], [50.70, 1.10]);
  assert.equal(n.vts.sector.name, 'GRIS NEZ');
  assert.equal(n.vts.visits[0].call, 'GRIS NEZ TRAFFIC');
});

test('STRAITREP: sector 7 to VTIS West on 73, across 103°44.5′E to VTIS Central on 14, across 104°02.1′E to VTIS East on 10', () => {
  const at = (lat, lon) => vtsSector('singapore', lat, lon)?.name;
  assert.equal(at(1.06, 103.62), 'SECTOR 7');
  assert.equal(at(1.18, 103.85), 'SECTOR 8');
  assert.equal(at(1.25, 104.05), 'SECTOR 9');
  assert.equal(vtsChannel('singapore', 1.06, 103.62), 73);
  assert.equal(rig({ dscMode: 'receive', area: 'singapore', lat: 1.06, lon: 103.62 }).dsc.channel, 73, 'the DSC drills start on VTIS West\'s channel');
  const r = rig({ area: 'singapore', lat: 1.0633, lon: 103.616 });
  assert.deepEqual(r.vts.sectors.map((s) => [s.call, s.ch]), [['VTIS WEST', 73], ['VTIS CENTRAL', 14], ['VTIS EAST', 10]]);
  assert.match(vtsTask(r.vts), /^Report to STRAITREP.*Sector 7 to VTIS WEST on channel 73; across 103°44\.5′E, sector 8 to VTIS CENTRAL on 14; across 104°02\.1′E, sector 9 to VTIS EAST on 10\..*She is in SECTOR 7: report to VTIS WEST on channel 73\.$/);
  // The report at the start, on 73.
  r.dsc.setChannel(73);
  assert.match(r.dsc.templates().vts, new RegExp(`^VTIS WEST VTIS WEST, THIS IS ${r.dsc.id.name}, CALL SIGN ${r.dsc.id.callSign}\\. STRAITREP REPORT, POSITION 01°04'N 103°37'E\\. OVER\\.$`));
  r.report();
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /VTIS WEST\. ROGER, REPORT RECEIVED\. KEEP LISTENING WATCH ON CHANNEL 73/);
  assert.match(rows(r)[0].label, /^STRAITREP report to VTIS WEST on channel 73 within 3 minutes of the start/);
  // Across 103°44.5′E: VTIS Central on 14; a call on 73 is sent there.
  r.go([1.10, 103.70], [1.14, 103.76]);
  assert.equal(r.vts.sector.name, 'SECTOR 8');
  r.dsc.transmit(`VTIS WEST, THIS IS ${r.dsc.id.name}. OVER.`);
  r.run(20);
  assert.match(r.dsc.rtLog.at(-1).text, /YOU ARE IN SECTOR 8 OF STRAITREP\. CALL VTIS CENTRAL ON CHANNEL 14/);
  r.dsc.setChannel(14);
  r.report();
  r.run(20);
  assert.equal(r.dsc.rtLog.at(-1).from, 'VTIS CENTRAL');
  assert.match(rows(r)[1].label, /^STRAITREP report to VTIS CENTRAL on channel 14 within 3 minutes of crossing 103°44\.5′E/);
  assert.equal(rows(r)[1].pass, true);
  assert.equal(r.vts.visits[1].elsewhere, 1);
  // Across 104°02.1′E: VTIS East on 10, not reported before the run ends.
  r.run(300);
  r.go([1.24, 104.0], [1.247, 104.045]);
  assert.equal(r.vts.sector.name, 'SECTOR 9');
  assert.equal(r.vts.visits.at(-1).call, 'VTIS EAST');
  r.run(200);
  r.end();
  const end = rows(r, true);
  assert.equal(end[2].pass, false);
  assert.match(end.at(-1).label, /^Listening watch on the STRAITREP station's channel/);
});
