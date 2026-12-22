// Signal lamp and Morse (js/lamp.js): text to Morse, flashes read at the sender's speed, a sending ended
// by the dark after it, a steady light, the range by day and night.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MORSE, toMorse, readFlashes, createLampReader, lampRangeM, lampSeen, beamAt, keyText, createLamps, callsForName, LAMP_GUIDE } from '../js/lamp.js';

/** Flashes for `text` at `unit` seconds, each length and gap scaled by `wobble(i)` (a hand's unevenness). */
function key(text, unit, wobble = () => 1) {
  const out = [];
  let t = 0, i = 0;
  const words = text.toUpperCase().split(' ');
  words.forEach((w, wi) => {
    [...w].forEach((c, ci) => {
      [...MORSE[c]].forEach((s, si) => {
        const len = (s === '.' ? 1 : 3) * unit * wobble(i++);
        out.push([t, t + len]);
        t += len + (si < MORSE[c].length - 1 ? unit * wobble(i++) : 0);
      });
      if (ci < w.length - 1) t += 3 * unit * wobble(i++);
    });
    if (wi < words.length - 1) t += 7 * unit * wobble(i++);
  });
  return out;
}

test('text to Morse', () => {
  assert.equal(toMorse('sos'), '... --- ...');
  assert.equal(toMorse('What ship'), '.-- .... .- - / ... .... .. .--.');
  assert.equal(toMorse('a#b'), '.- -...');
});

test('flashes read at the sender\'s own speed, slow or quick, with a hand\'s unevenness', () => {
  for (const unit of [0.12, 0.2, 0.35]) {
    assert.equal(readFlashes(key('WHAT SHIP', unit)).text, 'WHAT SHIP', `${unit} s`);
  }
  // ±20 % on every element, as a hand keys it.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const wob = () => 0.8 + 0.4 * rnd();
  assert.equal(readFlashes(key('MV ATLAS 5', 0.2, wob)).text, 'MV ATLAS 5');
  const r = readFlashes(key('SOS', 0.25));
  assert.equal(r.code, '... --- ...');
  assert.ok(Math.abs(r.unit - 0.25) < 0.01);
  // All dots or all dashes: read against the guide's unit.
  assert.equal(readFlashes(key('E', 0.2)).text, 'E');
  assert.equal(readFlashes(key('T', 0.2)).text, 'T');
  assert.equal(readFlashes(key('O', 0.2)).text, 'O');
  assert.equal(readFlashes(Array.from({ length: 9 }, (_, i) => [i * 0.2, i * 0.2 + 0.1])).text, '*', 'nine dots: no such letter');
});

test('a reader: keyed edges, the sending ended by the dark after it; a steady light', () => {
  const got = [];
  const r = createLampReader({ onText: (x) => got.push(x) });
  const T0 = 100;
  for (const [a, b] of key('AB', 0.2)) { r.step(T0 + a); r.set(true, T0 + a); r.step(T0 + b); r.set(false, T0 + b); }
  const end = T0 + key('AB', 0.2).at(-1)[1];
  r.step(end + 1);
  assert.equal(got.length, 0, 'not ended yet');
  r.step(end + LAMP_GUIDE.endS + 0.01);
  assert.deepEqual(got.map((x) => [x.text, x.at, x.flashes]), [['AB', T0, 6]]);
  r.set(true, 200);
  r.step(200 + LAMP_GUIDE.steadyS + 0.1);
  r.set(false, 206);
  r.step(220);
  assert.deepEqual(got.slice(1).map((x) => [x.steady, x.at]), [[true, 200]]);
});

test('seen by day 2 NM (MSC.95(72)), further at night, no further than the visibility; in its beam', () => {
  assert.equal(lampRangeM(1), 2 * 1852);
  assert.equal(lampRangeM(0), LAMP_GUIDE.nightNm * 1852);
  assert.equal(lampRangeM(0, 900), 900);
  // The beam: half its peak 4.5° off its axis, a tenth 7° off (a half and a tenth peak divergence of 9° and 14°).
  assert.equal(beamAt(0), 1);
  assert.ok(Math.abs(beamAt(4.5) - 0.5) < 1e-9 && Math.abs(beamAt(-7) - 0.1) < 1e-9);
  assert.equal(beamAt(8), 0);
  // Aimed north: a ship 2° off the beam's axis sees it bright, 6° off dim, 10° off not at all.
  const lamp = { e: 0, n: 0, aim: 0 };
  const at = (deg, m) => ({ e: Math.sin(deg * Math.PI / 180) * m, n: Math.cos(deg * Math.PI / 180) * m });
  assert.ok(lampSeen(lamp, at(2, 1000), { day: 1 }) > 0.8);
  const dim = lampSeen(lamp, at(6, 1000), { day: 1 });
  assert.ok(dim > 0.1 && dim < 0.5, `${dim}`);
  assert.equal(lampSeen(lamp, at(10, 1000), { day: 1 }), 0);
  assert.equal(lampSeen(lamp, at(0, 2.2 * 1852), { day: 1 }), 0, 'beyond its range by day');
  assert.ok(lampSeen(lamp, at(0, 2.2 * 1852), { day: 0 }) > 0.5, 'within it at night');
});

test('keyText keys as the reader reads', () => {
  assert.equal(readFlashes(keyText('de mv atlas', 0.24)).text, 'DE MV ATLAS');
  assert.deepEqual(keyText('E', 0.2), [[0, 0.2]]);
});

test('lamps: her own sending read back; another ship\'s, through the network\'s unevenness, seen in its beam', () => {
  const read = [];
  const L = createLamps({ onRead: (r) => read.push(r) });
  const own = { e: 0, n: 0 };
  // Hers: AA keyed by hand.
  let now = 10;
  for (const [a, b] of keyText('AA', 0.2)) {
    L.step(10 + a, { own });
    assert.equal(L.key(true, 10 + a, 45).on, true);
    L.step(10 + b, { own });
    assert.equal(L.key(false, 10 + b).w, Math.round((10 + b) * 1000));
  }
  assert.equal(L.key(false, 12), null, 'no change, no edge');
  for (now = 12; now < 20; now += 0.05) L.step(now, { own });
  assert.deepEqual(read.map((r) => [r.kind, r.text]), [['sent', 'AA']]);

  // Another bridge's, 1000 m to the north-east, aimed at her (225°), on her own clock 5000 s ahead, each
  // edge late by 0..0.3 s (in order, as one channel keeps them).
  const ship = { id: -11, e: 707, n: 707 };
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const edges = keyText('DE MV ATLAS', 0.2).flatMap(([a, b]) => [{ on: true, w: (5020 + a) * 1000, a: 225, at: 20 + a + 0.3 * rnd() }, { on: false, w: (5020 + b) * 1000, a: 225, at: 20 + b + 0.3 * rnd() }]);
  for (let i = 1; i < edges.length; i++) edges[i].at = Math.max(edges[i].at, edges[i - 1].at);
  let lit = 0;
  for (now = 20; now < 45; now += 0.02) {
    while (edges.length && edges[0].at <= now) L.remote(ship, edges.shift(), now);
    L.step(now, { own, day: 1 });
    if (L.shown(-11)) lit++;
  }
  assert.ok(lit > 50, 'shown lit');
  const seen = read.filter((r) => r.kind === 'seen');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].text, 'DE MV ATLAS');
  assert.ok(Math.abs(seen[0].brg - 45) < 0.5);

  // Aimed away (90°): not seen, not read.
  const away = { id: -12, e: 707, n: 707 };
  for (const [a, b] of keyText('E', 0.2)) { L.remote(away, { on: true, w: (6000 + a) * 1000, a: 90 }, 45 + a); L.remote(away, { on: false, w: (6000 + b) * 1000, a: 90 }, 45 + b); }
  for (now = 45; now < 55; now += 0.05) L.step(now, { own });
  assert.equal(read.filter((r) => r.kind === 'seen').length, 1);
});

test('lamps: a ship of the traffic answers on her lamp', () => {
  const read = [];
  const L = createLamps({ onRead: (r) => read.push(r) });
  const own = { e: 0, n: 0 };
  const ship = { id: 7, e: 0, n: 1500 };
  L.play(ship, 'DE AURORA', 5, 180);
  for (let now = 0; now < 30; now += 0.05) L.step(now, { own, day: 0 });
  assert.deepEqual(read.map((r) => [r.kind, r.text, Math.round(r.brg)]), [['seen', 'DE AURORA', 0]]);
  assert.ok(callsForName('AA AA AA'));
  assert.ok(callsForName('AAAA'));
  assert.ok(callsForName('WHAT SHIP'));
  assert.ok(!callsForName('SOS'));
});

test('lamp3d: the light snaps on and off inside 60 ms; seen from in its beam and range only', async () => {
  const { stepLampLevel, remoteLampBrightness, LAMP_EDGE_S } = await import('../js/lamp3d.js');
  assert.ok(LAMP_EDGE_S <= 0.06);
  assert.equal(stepLampLevel(0, true, 0.06), 1);
  assert.equal(stepLampLevel(1, false, 0.06), 0);
  const half = stepLampLevel(0, true, LAMP_EDGE_S / 2);
  assert.ok(half > 0.4 && half < 0.6);
  // Scene frame: x = −east, z = north. A lamp 1000 m north of the camera aimed south (at it), then away.
  const at = { lampX: 0, lampZ: 1000, camX: 0, camZ: 0, day: 0 };
  assert.ok(remoteLampBrightness({ ...at, aim: 180 }) > 0.9);
  assert.equal(remoteLampBrightness({ ...at, aim: 0 }), 0);
  assert.equal(remoteLampBrightness({ ...at, aim: 180, visM: 500 }), 0, 'beyond the visibility');
});

test('the all-round light at the mast: seen from every side, 5 NM at night (Annex I/12) and 1 NM by day', () => {
  const NM = 1852, lamp = { e: 0, n: 0, aim: 0, mast: true };
  for (const brg of [0, 90, 180, 270]) {
    const at = (nm) => ({ e: Math.sin(brg * Math.PI / 180) * nm * NM, n: Math.cos(brg * Math.PI / 180) * nm * NM });
    assert.equal(lampSeen(lamp, at(3), { day: 0 }), 1, `${brg}° at night`);
    assert.equal(lampSeen(lamp, at(5.1), { day: 0 }), 0);
    assert.ok(lampSeen(lamp, at(0.7), { day: 1 }) > 0.9, `${brg}° by day`);
    assert.equal(lampSeen(lamp, at(1.1), { day: 1 }), 0);
  }
  assert.equal(lampSeen(lamp, { e: 0, n: 900 }, { day: 0, visM: 800 }), 0, 'no further than the visibility');
});

test('lamps: keyed at the mast by default, its edge says so, and a ship well off the aim reads it', () => {
  const L = createLamps(), read = [];
  assert.equal(L.key(true, 1, 90).mast, true);
  L.key(false, 1.2);
  L.own.mast = false;
  assert.equal(L.key(true, 2, 90).mast, false);
  // Aimed east, she being to the south: only the all-round light is seen.
  const seen = createLamps({ onRead: (r) => read.push(r) }), ship = { id: -11, e: 0, n: 1500 };
  for (const [a, b] of keyText('AA', 0.2)) {
    seen.remote(ship, { on: true, w: (10 + a) * 1000, a: 90, mast: true }, 10 + a);
    seen.remote(ship, { on: false, w: (10 + b) * 1000, a: 90, mast: true }, 10 + b);
  }
  for (let now = 10; now < 25; now += 0.05) seen.step(now, { own: { e: 0, n: 0 }, day: 0 });
  assert.deepEqual(read.map((r) => r.text), ['AA']);
});

test('lamp3d: the all-round light stands over the higher of her masts', async () => {
  const { mastLampLocal, remoteLampBrightness, MAST_LAMP_ABOVE_M } = await import('../js/lamp3d.js');
  assert.deepEqual(mastLampLocal({ mastheadFwd: [0, 20, 60], mastheadAft: [0, 32, -50] }), [0, 32 + MAST_LAMP_ABOVE_M, -50]);
  assert.deepEqual(mastLampLocal({ mastheadFwd: [0, 9, 2], mastheadAft: null }), [0, 9 + MAST_LAMP_ABOVE_M, 2]);
  assert.equal(mastLampLocal({}), null);
  assert.equal(remoteLampBrightness({ lampX: 0, lampZ: 1000, camX: 0, camZ: 0, day: 0, aim: 0, mast: true }), 1);
});
