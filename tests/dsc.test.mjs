import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';
import { satcIdentity } from '../js/gmdss/satc.js';
import { createDsc, dscRows, dscPos, dscMmsi, parsePos, parseHhmm, DSC_GUIDE } from '../js/gmdss/dsc.js';
import { vhfRangeNm } from '../js/gmdss/vhf.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const MARMARA = { lat: 41.1, lon: 29.06 };
const NEAR = { lat: 41.16, lon: 29.08 };

/** A set on a test clock; `run(s)` steps it second by second. */
function rig(opts) {
  const clock = { t: 0 };
  const events = [];
  const dsc = createDsc({ seed: 7, at: MARMARA, areaId: 'istanbul', record: { event: (time, kind, text) => events.push({ time, kind, text }) }, clock: () => clock.t, ...opts });
  const run = (s) => { for (let i = 0; i < s; i++) { clock.t += 1; dsc.step(1, MARMARA); } };
  return { dsc, clock, events, run };
}
test('a multiplayer seat\'s set: her AIS MMSI, and an Inmarsat mobile number under its MID; ships\' calls heard within VHF range', () => {
  const a = createDsc({ seed: 7, at: MARMARA, areaId: 'istanbul', identity: { name: 'Sea Cat', callSign: 'TCFT0', mmsi: 271557687 } });
  assert.equal(a.id.mmsi, '271557687');
  assert.match(satcIdentity(7, { mmsi: 271557687 }).imn, /^4271\d{5}$/);
  assert.notEqual(satcIdentity(7, { mmsi: 271557687 }).imo, satcIdentity(7, { mmsi: 271076206 }).imo);
  assert.deepEqual(satcIdentity(7, {}), satcIdentity(7), 'solo: unchanged');
  const { dsc, run } = rig();
  const call = (dsc, at) => ({ seat: 1, from: 'SEA CAT', text: 'DSC', dsc, at });
  const alert = { kind: 'distress', cat: 'distress', mmsi: '271557687', to: 'all', nat: 'flooding', lat: 41.2, lon: 29.1, utc: 34200 };
  // Beyond her and the caller's reach (both antennas some 20 m up when the call does not say): not heard.
  const reach = vhfRangeNm(20, dsc.antennaM);
  assert.equal(dsc.fromNet(call(alert, [MARMARA.lat + (reach + 1) / 60, MARMARA.lon])), false);
  // A caller whose antenna stands higher is heard further.
  assert.equal(dsc.signal({ at: [MARMARA.lat + (reach + 1) / 60, MARMARA.lon], ah: 60 }) > 0, true);
  assert.equal(dsc.rx.length, 0);
  assert.ok(dsc.fromNet(call(alert, [41.2, 29.1])));
  assert.equal(dsc.alarm, true);
  assert.match(dsc.rx[0].text, /^DISTRESS 271557687 SEA CAT, FLOODING, 41°12'N 029°06'E 0930 UTC/);
  // Its self-cancel silences the set.
  assert.ok(dsc.fromNet(call({ ...alert, kind: 'cancel' }, [41.2, 29.1])));
  assert.equal(dsc.alarm, false);
  assert.equal(dsc.rx.at(-1).kind, 'cancel');
  // An RT call on 16 heard with the set on 16, not on 12; an individual call to another MMSI not heard.
  assert.ok(dsc.fromNet({ from: 'SEA CAT', text: 'MAYDAY RELAY', ch: 16, at: [41.2, 29.1] }));
  dsc.setChannel(12);
  assert.equal(dsc.fromNet({ from: 'SEA CAT', text: 'ON 16 ONLY', ch: 16, at: [41.2, 29.1] }), false);
  assert.equal(dsc.fromNet(call({ kind: 'individual', cat: 'routine', mmsi: '271557687', to: '271000000', ch: 72 }, [41.2, 29.1])), false);
  // Her own alert acknowledged by another ship: no more repeats, the RT on 16.
  dsc.sendDistress('fire');
  const sent = dsc.tx.length;
  assert.ok(dsc.fromNet(call({ kind: 'ack', cat: 'distress', mmsi: '271557687', to: dsc.id.mmsi, of: dsc.id.mmsi }, [41.2, 29.1])));
  assert.equal(dsc.distress.ackBy, 'SEA CAT');
  assert.equal(dsc.channel, 16);
  run(600);
  assert.equal(dsc.tx.length, sent);
});

/** The first seed whose receive drill has (or has not) the coast station acknowledging. */
function seedFor(withCs) {
  for (let seed = 1; seed < 200; seed++) {
    const d = createDsc({ seed, mode: 'receive', at: MARMARA, areaId: 'istanbul', casualtyAt: NEAR });
    if ((d.casualty.csAck !== undefined) === withCs) return seed;
  }
  throw new Error('no seed');
}

test('DSC formats: position in degrees and minutes, typed positions and times, her MMSI under her flag\'s MID', () => {
  assert.equal(dscPos(41.0712, 28.96), "41°04'N 028°58'E");
  assert.equal(dscPos(-1.5, -30.25), "01°30'S 030°15'W");
  assert.equal(dscPos(NaN, 1), 'NO POSITION');
  const p = parsePos('41 04.2N 028 57.5E');
  assert.ok(Math.abs(p.lat - 41.07) < 1e-9 && Math.abs(p.lon - 28.958333) < 1e-5);
  assert.deepEqual(parsePos("41°04.2'N 028°57.5'E"), p);
  assert.equal(parsePos('41 64.0N 028 57.5E'), null);
  assert.equal(parsePos('somewhere'), null);
  assert.equal(parseHhmm('0930'), 9.5 * 3600);
  assert.equal(parseHhmm('21:05 UTC'), 21 * 3600 + 300);
  assert.equal(parseHhmm('2460'), null);
  const mmsi = dscMmsi(7);
  assert.match(mmsi, /^\d{9}$/);
  assert.equal(mmsi.slice(0, 3), satcIdentity(7).imn.slice(1, 4));
});

test('a distress alert received with no coast station answering: alarm, repeats every 3.5–4.5 min, RT acknowledgement after 5 minutes, the RCC informed', () => {
  const { dsc, clock, run } = rig({ seed: seedFor(false), mode: 'receive', casualtyAt: NEAR });
  const c = dsc.casualty;
  assert.equal(dsc.channel, 12, 'the RT starts on the VTS channel');
  run(c.firstAt);
  assert.equal(dsc.rx.length, 1);
  assert.equal(dsc.rx[0].kind, 'distress');
  assert.ok(dsc.alarm && !dsc.alarmAck);
  run(5);
  assert.ok(dsc.ack());
  assert.ok(!dsc.alarm && dsc.alarmAck);
  assert.ok(dsc.setChannel(16));
  run(30);
  assert.ok(dsc.rtLog.some((m) => m.from === c.name && /^MAYDAY MAYDAY MAYDAY/.test(m.text)), 'her MAYDAY heard on 16');
  run(DSC_GUIDE.repeatS[1]);
  const alerts = dsc.rx.filter((m) => m.kind === 'distress');
  assert.equal(alerts.length, 2, 'repeated');
  const gap = alerts[1].at - alerts[0].at;
  assert.ok(gap >= DSC_GUIDE.repeatS[0] && gap <= DSC_GUIDE.repeatS[1] + 1, `repeat after ${gap} s`);
  assert.ok(dsc.alarm, 'the repeat sounds again');
  dsc.ack();
  while (clock.t - c.firstAt < DSC_GUIDE.listenS) run(1);
  dsc.transmit(dsc.templates().received);
  assert.ok(c.rtAckAt !== null);
  run(30);
  assert.ok(dsc.rtLog.some((m) => m.from === c.name && /PERSONS ON BOARD/.test(m.text)));
  const n = dsc.rx.filter((m) => m.kind === 'distress').length;
  run(DSC_GUIDE.repeatS[1] + 5);
  assert.equal(dsc.rx.filter((m) => m.kind === 'distress').length, n, 'no more repeats once acknowledged');
  let rows = dscRows(dsc, { time: clock.t });
  assert.equal(rows.find((r) => r.id === 'dsc-watch').pass, true);
  assert.equal(rows.find((r) => r.id === 'dsc-rt-ack').pass, true);
  assert.equal(rows.find((r) => r.id === 'dsc-inform').pass, null);
  dsc.transmit(`${dsc.templates().csCall}MAYDAY RELAY RECEIVED, PROCEEDING`);
  rows = dscRows(dsc, { over: true, time: clock.t });
  assert.equal(rows.find((r) => r.id === 'dsc-inform').pass, true);
  assert.equal(rows.find((r) => r.id === 'dsc-no-dsc').pass, true);
});

test('a ship sends no DSC acknowledgement or all-ships relay of a VHF distress alert; an RT acknowledgement inside the 5 minutes is early', () => {
  const { dsc, clock, run } = rig({ seed: seedFor(false), mode: 'receive', casualtyAt: NEAR });
  run(dsc.casualty.firstAt + 2);
  const u = dsc.rx[0].uid;
  assert.ok(dsc.dscAck(u));
  assert.ok(dsc.dscRelay(u));
  dsc.setChannel(16);
  dsc.transmit(dsc.templates().received);
  const rows = dscRows(dsc, { over: true, time: clock.t });
  const no = rows.find((r) => r.id === 'dsc-no-dsc');
  assert.equal(no.pass, false);
  assert.match(no.value, /DSC acknowledgement and an all-ships DSC relay/);
  const rt = rows.find((r) => r.id === 'dsc-rt-ack');
  assert.equal(rt.pass, false);
  assert.match(rt.value, /before the 5 minutes/);
  assert.equal(rows.find((r) => r.id === 'dsc-watch').pass, false, 'the alarm was never silenced');
});

test('the coast station acknowledges: no RT acknowledgement needed; its MAYDAY RELAY heard only with the set on 16', () => {
  for (const on16 of [true, false]) {
    const { dsc, clock, run } = rig({ seed: seedFor(true), mode: 'receive', casualtyAt: NEAR });
    const c = dsc.casualty;
    run(c.firstAt + 3);
    dsc.ack();
    if (on16) dsc.setChannel(16);
    while (c.csAckAt === null) run(1);
    assert.ok(dsc.rx.some((m) => m.kind === 'ack' && m.from === 'ISTANBUL RADIO'));
    assert.ok(!dsc.alarm, 'an acknowledgement does not sound the alarm');
    run(80);
    assert.equal(c.relayHeard, on16);
    const rows = dscRows(dsc, { over: true, time: clock.t });
    assert.equal(rows.find((r) => r.id === 'dsc-cs-ack').pass, on16);
    assert.ok(!rows.some((r) => r.id === 'dsc-rt-ack'));
    assert.equal(rows.find((r) => r.id === 'dsc-watch').pass, on16);
  }
});

test('a false alert: sent by mistake, self-cancelled on the set, then cancelled to all stations on 16 with her identity and the alert\'s time', () => {
  const { dsc, clock, run, events } = rig({ mode: 'false' });
  run(20);
  const d = dsc.distress;
  assert.ok(d && d.byMistake && d.alerts === 1);
  assert.ok(events.some((e) => e.kind === 'warning' && /sent by mistake/.test(e.text)));
  assert.equal(dscRows(dsc, { time: clock.t }).find((r) => r.id === 'dsc-self-cancel').pass, null);
  assert.ok(dsc.selfCancel());
  assert.equal(dsc.channel, 16);
  assert.ok(!dsc.selfCancel(), 'once');
  dsc.transmit(dsc.templates().cancel);
  run(30);
  assert.ok(dsc.rtLog.some((m) => m.from === 'ISTANBUL RADIO' && /IS CANCELLED/.test(m.text)));
  const rows = dscRows(dsc, { over: true, time: clock.t });
  assert.equal(rows.find((r) => r.id === 'dsc-self-cancel').pass, true);
  assert.equal(rows.find((r) => r.id === 'dsc-voice-cancel').pass, true);

  // Without the alert's time and not to all stations: the voice cancellation fails; no self-cancel: repeated.
  const b = rig({ mode: 'false' });
  b.run(20);
  b.dsc.setChannel(16);
  b.dsc.transmit(`THIS IS ${b.dsc.id.name}, ${b.dsc.id.callSign}. PLEASE CANCEL MY DISTRESS ALERT.`);
  b.run(DSC_GUIDE.cancelS + 10);
  const r2 = dscRows(b.dsc, { over: true, time: b.clock.t });
  assert.equal(r2.find((r) => r.id === 'dsc-self-cancel').pass, false);
  const v = r2.find((r) => r.id === 'dsc-voice-cancel');
  assert.equal(v.pass, false);
  assert.match(v.value, /not to all stations/);
  assert.match(v.value, /without the alert's time/);
});

test('her own alert in a real emergency: nature and position from the GNSS, acknowledged by the coast station, the MAYDAY on 16 follows', () => {
  const { dsc, clock, run } = rig({});
  run(10);
  assert.ok(dsc.sendDistress('fire'));
  assert.ok(!dsc.sendDistress('fire'), 'one alert running');
  assert.equal(dsc.distress.nature, 'fire');
  assert.ok(Math.abs(dsc.distress.lat - MARMARA.lat) < 1e-9);
  while (dsc.distress.ackAt === null) run(1);
  assert.equal(dsc.distress.ackBy, 'ISTANBUL RADIO');
  assert.ok(dsc.distress.ackAt - dsc.distress.at <= 90);
  assert.equal(dsc.channel, 16);
  dsc.transmit(dsc.templates().mayday);
  const rows = dscRows(dsc, { over: true, time: clock.t, genuine: true });
  assert.equal(rows.find((r) => r.id === 'dsc-alert').pass, true);
  // The same alert with no emergency is a false alert to cancel.
  assert.equal(dscRows(dsc, { over: true, time: clock.t }).find((r) => r.id === 'dsc-self-cancel').pass, false);
});

test('no GNSS input: the set holds a position over 4 h old until her position and its time are entered by hand', () => {
  const { dsc, clock, run } = rig({ mode: 'position' });
  assert.equal(dsc.pos.source, 'none');
  assert.ok(dsc.utc() - dsc.pos.utc > DSC_GUIDE.posAgeS);
  run(60);
  assert.ok(!dsc.enterPosition('nowhere', '0930'));
  const lat = MARMARA.lat, lon = MARMARA.lon;
  const fmt = (v, w, h) => `${String(Math.floor(v)).padStart(w, '0')} ${((v % 1) * 60).toFixed(1).padStart(4, '0')}${h}`;
  assert.ok(dsc.enterPosition(`${fmt(lat, 2, 'N')} ${fmt(lon, 3, 'E')}`, '0931'));
  assert.equal(dsc.pos.source, 'manual');
  let row = dscRows(dsc, { time: clock.t }).find((r) => r.id === 'dsc-position');
  assert.equal(row.pass, true, row.value);
  // 3 NM off: fails.
  const b = rig({ mode: 'position' });
  b.run(60);
  b.dsc.enterPosition(`${fmt(lat + 0.05, 2, 'N')} ${fmt(lon, 3, 'E')}`, '0931');
  row = dscRows(b.dsc, { time: b.clock.t }).find((r) => r.id === 'dsc-position');
  assert.equal(row.pass, false);
});

test('in a session: the receive drill puts the vessel in distress on the chart ahead of her, briefs the task and assesses it', () => {
  for (const id of ['istanbul', 'canakkale', 'dover']) {
    const area = load(id);
    const s = createSession(area, { seed: 5, dsc: 'receive' });
    const c = s.dsc.casualty;
    assert.ok(c, id);
    const [e, n] = area.projection.toEN(c.lat, c.lon);
    assert.ok(area.covers(e, n), `${id}: on the chart`);
    assert.ok(area.depthAt(e, n) > 5, `${id}: afloat (${area.depthAt(e, n).toFixed(1)} m)`);
    const d = Math.hypot(e - s.own.e, n - s.own.n);
    assert.ok(d > 4000 && d < 12000, `${id}: ${Math.round(d)} m off`);
    assert.ok(briefing(s).tasks.some((t) => /DSC watch/.test(t)), id);
  }
  const s = createSession(load('istanbul'), { seed: 5, dsc: 'receive' });
  for (let i = 0; i < (s.dsc.casualty.firstAt + 5) * 4; i++) s.step(0.25);
  assert.equal(s.dsc.rx[0]?.kind, 'distress');
  assert.ok(assess(s).some((r) => r.id === 'dsc-watch'));
  // Off: nothing happens and nothing is assessed.
  const off = createSession(load('istanbul'), { seed: 5 });
  for (let i = 0; i < 400; i++) off.step(0.25);
  assert.equal(off.dsc.rx.length, 0);
  assert.ok(!assess(off).some((r) => r.id.startsWith('dsc-')));
});

test('the Strait of Gibraltar: Tarifa Traffic keeps the DSC watch for MRCC Tarifa; the casualty is a Spanish fishing vessel', () => {
  const d = createDsc({ seed: 4, mode: 'receive', at: { lat: 35.93, lon: -5.70 }, areaId: 'gibraltar', casualtyAt: { lat: 35.97, lon: -5.62 } });
  assert.equal(d.cs.name, 'TARIFA TRAFFIC');
  assert.equal(d.cs.mmsi, '002240994');
  assert.equal(d.mrcc, 'MRCC TARIFA');
  assert.match(String(d.casualty.mmsi), /^224\d{6}$/);
  assert.ok(['NUEVO SAN PEDRO', 'HERMANOS PEREZ', 'VIRGEN DEL MAR', 'PUNTA PALOMA'].includes(d.casualty.name), d.casualty.name);
});

test('the Dover Strait: Dover Coastguard keeps the DSC watch for MRCC Dover; the casualty is a French trawler', () => {
  const d = createDsc({ seed: 4, mode: 'receive', at: { lat: 51.2, lon: 1.7 }, areaId: 'dover', casualtyAt: { lat: 51.1, lon: 1.6 } });
  assert.equal(d.cs.name, 'DOVER COASTGUARD');
  assert.equal(d.cs.mmsi, '002320010');
  assert.equal(d.mrcc, 'MRCC DOVER');
  assert.match(String(d.casualty.mmsi), /^227\d{6}$/);
  assert.ok(['ETOILE DU NORD', 'NOTRE DAME DES FLOTS', 'MARIE-JEANNE', 'LA BOULONNAISE'].includes(d.casualty.name), d.casualty.name);
});

test('off Zhoushan: Shanghai MRCC keeps the coast\'s DSC watch but is out of VHF range; the casualty is a Zhoushan trawler', () => {
  const at = { lat: 30.2, lon: 123.0 };
  const d = createDsc({ seed: 4, mode: 'receive', at, areaId: 'zhoushan', casualtyAt: { lat: 30.25, lon: 123.05 } });
  assert.equal(d.cs.name, 'SHANGHAI MRCC');
  assert.equal(d.cs.mmsi, '004122100');
  assert.equal(d.mrcc, 'MRCC SHANGHAI');
  const distNm = Math.hypot((d.cs.lat - at.lat) * 60, (d.cs.lon - at.lon) * 60 * Math.cos(30.6 * Math.PI / 180));
  assert.ok(distNm > DSC_GUIDE.rangeNm, `${distNm.toFixed(0)} NM`);
  assert.match(String(d.casualty.mmsi), /^412\d{6}$/);
  assert.match(d.casualty.name, /^ZHE[A-Z]+YU \d{5}$/);
});

test('the Singapore Strait: Singapore POCC keeps the DSC watch for MRCC Singapore; the casualty is an Indonesian fishing boat', () => {
  const d = createDsc({ seed: 4, mode: 'receive', at: { lat: 1.10, lon: 103.70 }, areaId: 'singapore', casualtyAt: { lat: 1.14, lon: 103.76 } });
  assert.equal(d.cs.name, 'SINGAPORE POCC');
  assert.equal(d.cs.mmsi, '005630002');
  assert.equal(d.mrcc, 'MRCC SINGAPORE');
  assert.match(String(d.casualty.mmsi), /^525\d{6}$/);
  assert.ok(['KM SINAR BAHARI', 'KM RAHMAT JAYA', 'KM BINTANG LAUT', 'KM SURYA MAS'].includes(d.casualty.name), d.casualty.name);
});
