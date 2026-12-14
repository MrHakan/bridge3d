import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';
import { openSeaChart } from '../js/areas/areas.js';
import { laneRoute } from '../js/route.js';
import {
  createNavtex, stationsFrom, lastSlot, navtexRows, navtexRegion, ntxPos, ntxText, NAVTEX_GUIDE, NAVTEX_LOCKED, NAVTEX_STATIONS
} from '../js/gmdss/navtex.js';

function load(id) {
  if (id === 'imazu') { const c = openSeaChart(); return makeArea(c, new Int16Array(c.grid.cols * c.grid.rows).fill(-60 / c.grid.scale)); }
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const MARMARA = { lat: 41.1, lon: 29.06 };

test('NAVTEX stations: from the Bosphorus Istanbul (D) first, Varna and Limnos in range; the Imazu cases\' fictional waters hear only their own', () => {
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
  assert.match(f, /^ZCZC D[AE]\d\d\n\d{6} UTC [A-Z]{3} \d\d\nISTANBUL TURK RADIO\n/);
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
  for (const id of ['istanbul', 'canakkale']) {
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

/** Distance of (e, n) from a route's legs, + to starboard. */
function offRoute(route, e, n) {
  let best = { d: Infinity };
  for (const leg of route.legs) {
    const a = route.waypoints[leg.from], de = e - a.e, dn = n - a.n;
    const t = Math.max(0, Math.min(leg.length, de * leg.ue + dn * leg.un));
    const ce = a.e + leg.ue * t, cn = a.n + leg.un * t, d = Math.hypot(e - ce, n - cn);
    if (d < best.d) best = { d, side: Math.sign(de * leg.un - dn * leg.ue) || 1, xtd: leg.xtdM };
  }
  return best;
}

test('the container beside her plan in every area: held on the plan she passes it too close; the berth fits inside the XTD limit', () => {
  for (const id of ['istanbul', 'canakkale', 'gibraltar', 'imazu']) {
    const area = load(id);
    for (const seed of [1, 7, 23, 101, 4242, 90001]) {
      for (const ship of ['container', 'tanker', 'bulk']) {
        const s = createSession(area, { seed, navtex: 'warning', density: 'light', ship });
        const h = s.navtex.hazard;
        assert.ok(h, `${id} ${seed}: a container`);
        assert.ok(!s.scenario.isLand(h.e, h.n) && area.depthAt(h.e, h.n) > s.own.spec.T + 4, `${id} ${seed} ${ship}: deep water`);
        const route = laneRoute(area, s.own, { direction: s.scenario.routeDirection ?? 'north' });
        const o = offRoute(route, h.e, h.n);
        const B = s.own.spec.B ?? s.own.spec.L * 0.16;
        // On the plan: hull to box under the guide's berth. Clear by the berth: inside the leg's XTD.
        assert.ok(o.d - B / 2 - 4 < NAVTEX_GUIDE.clearM, `${id} ${seed} ${ship}: ${Math.round(o.d)} m off the plan`);
        assert.ok(NAVTEX_GUIDE.clearM + B / 2 + 4 - o.d <= o.xtd, `${id} ${seed} ${ship}: needs ${Math.round(NAVTEX_GUIDE.clearM + B / 2 + 4 - o.d)} m, XTD ${o.xtd}`);
        // The SAR casualty at sea on the chart.
        const sar = s.navtex.plan.find((p) => p.kind === 'sar');
        const m = /IN POSITION (\d\d) (\d\d\.\d\d) ([NS]) - (\d{3}) (\d\d\.\d\d) ([EW])/.exec(sar.text);
        assert.ok(m, sar.text);
        const lat = (+m[1] + m[2] / 60) * (m[3] === 'S' ? -1 : 1), lon = (+m[4] + m[5] / 60) * (m[6] === 'W' ? -1 : 1);
        const [e, n] = area.projection.toEN(lat, lon);
        assert.ok(!s.scenario.isLand(e, n), `${id} ${seed}: SAR position at sea`);
      }
    }
  }
});

test('reported where it was a quarter of an hour before, carried to where it lies; no jump at the first step', () => {
  const s = createSession(load('istanbul'), { seed: 7, navtex: 'warning', density: 'light' });
  const h = s.navtex.hazard, e0 = h.e, n0 = h.n;
  assert.ok(Math.hypot(h.rep.e - h.e, h.rep.n - h.n) > 100, 'the current carried it on');
  s.step(0.25);
  assert.ok(Math.hypot(h.e - e0, h.n - n0) < 5);
});

test('the SAR message: silencing the alarm is not reading it; B3B4 00 is printed whatever the setting', () => {
  let t = 0;
  const nav = createNavtex({ seed: 3, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, clock: () => t });
  assert.ok(nav.toggleStation('D'));
  const sar = nav.plan.find((p) => p.kind === 'sar');
  while (t < sar.at + 1) { t += 1; nav.step(1); }
  const m = nav.messages.find((x) => x.subject === 'D');
  assert.ok(m, 'printed with Istanbul rejected');
  assert.ok(nav.rejected.length > 0 || nav.messages.every((x) => x.subject === 'D' || x.stored));
  t += 30; nav.ack();
  t += 870; nav.read(m.uid);
  const row = navtexRows(nav, { over: true, time: t }).find((r) => r.id === 'navtex-sar');
  assert.equal(row.pass, false);
  assert.match(row.value, /read after 90\d s/);
  // Read inside the 2 minutes: passes.
  let t2 = 0;
  const b = createNavtex({ seed: 3, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, clock: () => t2 });
  while (t2 < sar.at + 1) { t2 += 1; b.step(1); }
  t2 += 60; b.read(b.messages.find((x) => x.subject === 'D').uid);
  assert.equal(navtexRows(b, { over: true, time: t2 }).find((r) => r.id === 'navtex-sar').pass, true);
});

test('the warnings as Turkish NAVTEX writes them: numbered in order, positions, the date-time group, no Turkish letters', () => {
  const nav = createNavtex({ seed: 5, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, unlit: { name: 'Kuruçeşme', chart: 'Fl G 3s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 13)) });
  const nums = nav.plan.filter((p) => /N\/W : \d+\/26/.test(p.text)).map((p) => +/N\/W : (\d+)/.exec(p.text)[1]);
  assert.equal(nums.length, 2);
  assert.ok(nums[1] === nums[0] + 1, nums.join(' '));
  const unlit = nav.plan.find((p) => p.kind === 'unlit');
  assert.match(unlit.text, /KURUCESME LIGHT IN POSITION \d\d \d\d\.\d\d N - \d{3} \d\d\.\d\d E \(FL G 3S\) TEMPORARILY UNLIT\.\nCAUTION ADVISED\./);
  assert.equal(ntxPos(41.0417, 29.02833), '41 02.50 N - 029 01.70 E');
  assert.equal(ntxText('İzmir Körfezi'), 'IZMIR KORFEZI');
  const m = nav.messages.find((x) => x.kind === 'unlit');
  assert.match(nav.frame(m), /^ZCZC DA\d\d\n13\d{4} UTC DEC 26\nISTANBUL TURK RADIO\n/);
  // The fictional waters' station X: its own slot, 03:50.
  assert.equal(NAVTEX_STATIONS.find((s) => s.id === 'X').slot, 230);
});

test('familiarisation: no NAVTEX drill even with the option on', () => {
  const s = createSession(load('istanbul'), { seed: 7, navtex: 'warning', familiarise: true });
  assert.equal(s.navtex.drill, false);
  assert.equal(s.navtex.hazard, null);
});

test('the Strait of Gibraltar: Tarifa (G) first, its warnings numbered NR-n/yyyy and signed as its station, MRCC Tarifa, no Turkish texts', () => {
  const at = { lat: 35.93, lon: -5.70 };
  const st = stationsFrom(at.lat, at.lon);
  assert.equal(st[0].id, 'G');
  assert.ok(st[0].distNm < 15);
  assert.ok(!st.some((s) => ['D', 'X'].includes(s.id)));
  // Tarifa's slots: 01:00 and every 4 h; at 09:30 the last was 09:00.
  assert.equal(lastSlot(NAVTEX_STATIONS.find((s) => s.id === 'G'), 9.5 * 3600), 9 * 3600);
  const nav = createNavtex({ seed: 5, mode: 'warning', at, areaId: 'gibraltar', waters: 'GIBRALTAR STRAIT', hazard: { e: 0, n: 0 }, unlit: { name: 'Punta Cires', chart: 'Fl 5s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 13)) });
  const text = nav.plan.map((p) => p.text).join('\n');
  const nums = nav.plan.filter((p) => /^NR-\d+\/2026$/m.test(p.text)).map((p) => +/NR-(\d+)\/2026/.exec(p.text)[1]);
  assert.ok(nums.length >= 2 && nums[1] === nums[0] + 1, nums.join(' '));
  assert.match(text, /GIBRALTAR STRAIT/);
  assert.match(text, /STATE MET AGENCY OF SPAIN/);
  assert.match(text, /MRCC TARIFA|TARIFA TRAFFIC/);
  assert.doesNotMatch(text, /TURNHOS|BANDIRMA|BLACK SEA|ANKARA/);
  const m = nav.messages.find((x) => x.kind === 'unlit');
  assert.match(nav.frame(m), /^ZCZC GA\d\d\n13\d{4} UTC DEC 26\nTARIFA NAVTEX STATION\n/);
});

test('the Dover Strait: Niton (K) first, the UK\'s WZ warnings, MRCC Dover, no Turkish, Spanish or Singapore texts', () => {
  const at = { lat: 51.2, lon: 1.7 };
  const st = stationsFrom(at.lat, at.lon);
  assert.equal(st[0].id, 'K');
  assert.ok(!st.some((s) => ['D', 'G', 'C'].includes(s.id)));
  // Niton's slots: 01:40 and every 4 h; at 09:30 the last was 05:40.
  assert.equal(lastSlot(NAVTEX_STATIONS.find((s) => s.id === 'K'), 9.5 * 3600), 5 * 3600 + 40 * 60);
  const nav = createNavtex({ seed: 5, mode: 'warning', at, areaId: 'dover', waters: 'DOVER STRAIT', hazard: { e: 0, n: 0 }, unlit: { name: 'Varne', chart: 'Fl R 5s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 13)) });
  const text = nav.plan.map((p) => p.text).join('\n');
  assert.match(text, /WZ \d+/);
  assert.match(text, /DOVER STRAIT/);
  assert.match(text, /MET OFFICE/);
  assert.match(text, /MRCC DOVER|DOVER COASTGUARD/);
  assert.doesNotMatch(text, /TURNHOS|BANDIRMA|BLACK SEA|ANKARA|TARIFA|ALBORAN|SINGAPORE/);
  const m = nav.messages.find((x) => x.kind === 'unlit');
  assert.match(nav.frame(m), /^ZCZC KA\d\d\n13\d{4} UTC DEC 26\nNITON RADIO\n/);
});

test('off Zhoushan: Shanghai (Q) first, its own warnings, MRCC Shanghai, no Singapore, Turkish or Spanish texts', () => {
  const at = { lat: 30.2, lon: 123.0 };
  assert.equal(navtexRegion('zhoushan', at), 'china');
  assert.equal(navtexRegion('singapore', { lat: 1.1, lon: 103.7 }), 'singapore');
  const st = stationsFrom(at.lat, at.lon);
  assert.equal(st[0].id, 'Q');
  assert.ok(st[0].distNm > 80 && st[0].distNm < 120, `${st[0].distNm} NM`);
  assert.ok(!st.some((s) => ['C', 'D', 'G', 'K', 'X'].includes(s.id)));
  // Shanghai's slots: 02:40 and every 4 h; at 09:30 the last was 06:40.
  assert.equal(lastSlot(NAVTEX_STATIONS.find((s) => s.id === 'Q'), 9.5 * 3600), 6 * 3600 + 40 * 60);
  const nav = createNavtex({ seed: 5, mode: 'warning', at, areaId: 'zhoushan', waters: 'EAST CHINA SEA OFF ZHOUSHAN', hazard: { e: 0, n: 0 }, unlit: { name: 'Zhongjieshan', chart: 'Fl 5s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 13)) });
  const text = nav.plan.map((p) => p.text).join('\n');
  assert.match(text, /SHANGHAI NAV WARNING \d+\/26/);
  assert.match(text, /EAST CHINA SEA OFF ZHOUSHAN/);
  assert.match(text, /MRCC SHANGHAI|SHANGHAI MRCC/);
  assert.doesNotMatch(text, /TURNHOS|BANDIRMA|ANKARA|TARIFA|SINGAPORE|NITON/);
  const m = nav.messages.find((x) => x.kind === 'unlit');
  assert.match(nav.frame(m), /^ZCZC QA\d\d\n13\d{4} UTC DEC 26\nSHANGHAI RADIO\n/);
});

test('the Singapore Strait: Singapore (C) first, its own warnings, MRCC Singapore, no Turkish or Spanish texts', () => {
  const at = { lat: 1.10, lon: 103.70 };
  const st = stationsFrom(at.lat, at.lon);
  assert.equal(st[0].id, 'C');
  assert.ok(st[0].distNm < 25);
  assert.ok(!st.some((s) => ['D', 'G', 'X'].includes(s.id)));
  // Singapore's slots: 00:20 and every 4 h; at 09:30 the last was 08:20.
  assert.equal(lastSlot(NAVTEX_STATIONS.find((s) => s.id === 'C'), 9.5 * 3600), 8 * 3600 + 20 * 60);
  const nav = createNavtex({ seed: 5, mode: 'warning', at, areaId: 'singapore', waters: 'SINGAPORE STRAIT', hazard: { e: 0, n: 0 }, unlit: { name: 'Raffles', chart: 'Fl(2) 10s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 13)) });
  const text = nav.plan.map((p) => p.text).join('\n');
  assert.match(text, /SINGAPORE NAVTEX WARNING \d+\/26/);
  assert.match(text, /SINGAPORE STRAIT/);
  assert.match(text, /METEOROLOGICAL SERVICE SINGAPORE/);
  assert.match(text, /MRCC SINGAPORE|VTIS/);
  assert.doesNotMatch(text, /TURNHOS|BANDIRMA|BLACK SEA|ANKARA|TARIFA|ALBORAN/);
  const m = nav.messages.find((x) => x.kind === 'unlit');
  assert.match(nav.frame(m), /^ZCZC CA\d\d\n13\d{4} UTC DEC 26\nSINGAPORE RADIO\n/);
});

test('a date-time group past midnight on 31 December is in the new year', () => {
  let t = 0;
  const nav = createNavtex({ seed: 5, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, unlit: { name: 'Kuruçeşme', chart: 'Fl G 3s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 31)), utc0: 23.5 * 3600, clock: () => t });
  assert.match(nav.dtg(), /^312330 UTC DEC 26$/);
  t = 3600;
  assert.match(nav.dtg(), /^010030 UTC JAN 27$/);
});

test('a warning issued past midnight on 31 December is numbered in the new year', () => {
  // Istanbul's slot D at 0030 UTC: its coastal warnings carry the year they are issued in.
  const nav = createNavtex({ seed: 5, mode: 'warning', at: MARMARA, areaId: 'istanbul', hazard: { e: 0, n: 0 }, unlit: { name: 'Kuruçeşme', chart: 'Fl G 3s', e: 100, n: 100 }, date: new Date(Date.UTC(2026, 11, 31)), utc0: 24 * 3600 + 40 * 60, clock: () => 0 });
  const numbers = nav.plan.filter((p) => p.subject === 'A').map((p) => /TURNHOS N\/W : \d+\/(\d\d)/.exec(p.text)?.[1]);
  assert.ok(numbers.length >= 2, `${numbers.length} coastal warnings`);
  assert.deepEqual(new Set(numbers), new Set(['27']));
});
