// Radar echo model: land and shadows, radar horizon, targets, bridges, gain and sea clutter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { echoRay, OFF_MAX, SART_GUIDE, radarHorizon, shipEcho, pulseLengthM, sectorise, createRadar, SECTORS, CELLS, RADAR_RANGES, RAIN_GUIDE, TRAIL_GUIDE, PI_LINES, piOffsetThrough } from '../js/radar.js';
import { radarPlots } from '../js/arpa.js';

const NM = 1852;
const quiet = { rng: () => 0.5, sea: 0, gain: 0.6, stc: 0, targets: [], bridges: [], buoys: [], antenna: 30, own: { e: 0, n: 0 } };
const ray = () => new Float32Array(CELLS);
const cellOf = (m, rangeM) => Math.floor(m / (rangeM / CELLS));

test('radar horizon follows 2.21 (√ha + √ht) nautical miles', () => {
  assert.ok(Math.abs(radarHorizon(30) / NM - 2.21 * Math.sqrt(30)) < 0.25);
  assert.ok(Math.abs(radarHorizon(30, 25) / NM - 2.21 * (Math.sqrt(30) + 5)) < 0.4);
});

test('a coast paints its face; the lower hill behind it is in shadow', () => {
  const rangeM = 6 * NM;
  // Coast 4 km north rising to 60 m, a 40 m hill 7 km north behind a valley.
  const heightAt = (e, n) => (n > 4000 && n < 5500 ? 60 : n >= 5500 && n < 6500 ? 0.8 : n >= 6500 && n < 8000 ? 40 : -30);
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt });
  // Only the face is lit: the plateau top is above the antenna and hidden behind its own edge.
  assert.ok(out.slice(cellOf(4000, rangeM), cellOf(4200, rangeM)).some((v) => v > 0.5), 'coast face');
  assert.equal(out[cellOf(5000, rangeM)], 0, 'plateau top behind the face');
  assert.equal(out[cellOf(2000, rangeM)], 0, 'open water before it');
  assert.equal(out[cellOf(7200, rangeM)], 0, 'hill behind the coast is shadowed');
  const due = echoRay(ray(), 180, rangeM, { ...quiet, heightAt });
  assert.ok(due.every((v) => v === 0), 'nothing to the south');
});

test('ship echoes appear at their range, within the beam, and not beyond the horizon', () => {
  const rangeM = 12 * NM;
  const heightAt = () => -50;
  const near = { e: 0, n: 5000, ...shipEcho({ L: 200, D: 20, T: 10 }) };
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt, targets: [near] });
  assert.ok(out[cellOf(5000, rangeM)] > 0.5);
  const off = echoRay(ray(), 10, rangeM, { ...quiet, heightAt, targets: [near] });
  assert.ok(off.every((v) => v === 0), 'a 10° miss is outside the beam');
  // A small craft 20 NM away with a 4 m echo height is below a 15 m antenna's horizon.
  const far = { e: 0, n: 20 * NM, rcs: 0.6, size: 12, height: 4 };
  const beyond = echoRay(ray(), 0, 24 * NM, { ...quiet, antenna: 15, heightAt, targets: [far] });
  assert.ok(beyond.every((v) => v === 0));
});

test('a ship paints her hull at the aspect she shows: end-on narrow and long, beam-on wide and short', () => {
  const rangeM = 3 * NM, cell = rangeM / CELLS;
  const heightAt = () => -50;
  const look = (heading) => {
    const ship = { e: 0, n: 3000, ...shipEcho({ L: 200, B: 32, D: 20, T: 10 }, heading) };
    let bearings = 0, centre = null;
    for (let b = -8; b <= 8; b += 0.05) {
      const out = echoRay(ray(), (b + 360) % 360, rangeM, { ...quiet, heightAt, targets: [ship] });
      if (out.some((v) => v > 0)) bearings++;
      if (Math.abs(b) < 0.01) centre = out;
    }
    const lit = [...centre.keys()].filter((c) => centre[c] > 0);
    return { width: bearings * 0.05, cells: lit.length, first: centre[lit[0]], last: centre[lit.at(-1)], from: lit[0] * cell };
  };
  const endOn = look(0), beamOn = look(90), sternOn = look(180), oblique = look(45);
  // 200 × 32 m at 3 km: end-on about B/r plus the 1.2° beam, beam-on about L/r plus the beam.
  assert.ok(beamOn.width > 2 * endOn.width, `width end-on ${endOn.width}° beam-on ${beamOn.width}°`);
  assert.ok(endOn.width < 2.4 && beamOn.width > 4.2, `width end-on ${endOn.width}° beam-on ${beamOn.width}°`);
  // In range: her length plus the pulse end-on, her beam plus the pulse beam-on.
  const pulse = pulseLengthM(rangeM);
  assert.equal(pulse, 45);
  assert.ok(Math.abs(endOn.cells * cell - (200 + pulse)) < 3 * cell, `end-on ${endOn.cells * cell} m`);
  assert.ok(Math.abs(beamOn.cells * cell - (32 + pulse)) < 3 * cell, `beam-on ${beamOn.cells * cell} m`);
  assert.ok(oblique.width > endOn.width && oblique.width < beamOn.width + 0.1, `oblique ${oblique.width}°`);
  // Bow or stern towards the radar paints the same footprint, starting at her near end.
  assert.ok(Math.abs(sternOn.cells - endOn.cells) <= 1 && Math.abs(endOn.from - 2900) < 2 * cell, `from ${endOn.from} m`);
  // The near edge is the brightest, the tail fades.
  assert.ok(endOn.first > endOn.last, `edge ${endOn.first} tail ${endOn.last}`);
});

test('pulse length grows with the range scale', () => {
  const m = RADAR_RANGES.map((r) => pulseLengthM(r.nm * NM));
  for (let i = 1; i < m.length; i++) assert.ok(m[i] >= m[i - 1], m.join(' '));
  assert.ok(m[0] <= 15 && m.at(-1) >= 120, m.join(' '));
});

test('lit land paints in a grain with its shore line brightest, not as a flat fill', () => {
  const rangeM = 3 * NM;
  // Level land 20 m high from 3 km out: every cell is lit (it rises out of the antenna's view line).
  const out = echoRay(ray(), 30, rangeM, { ...quiet, heightAt: (e, n) => (Math.hypot(e, n) > 3000 ? 20 : -30) });
  // The shore lies within the ground sampling's ±24 m of 3 km.
  const shore = out.findIndex((v, c) => c >= cellOf(2950, rangeM) && v > 0);
  assert.ok(Math.abs(shore - cellOf(3000, rangeM)) <= cellOf(30, rangeM) + 1, `shore at cell ${shore}`);
  const land = [...out.slice(shore, cellOf(5400, rangeM))];
  assert.ok(land.every((v) => v > 0), 'lit throughout');
  assert.ok(new Set(land.map((v) => Math.round(v * 20))).size >= 5, `levels ${[...new Set(land.map((v) => Math.round(v * 20)))]}`);
  const sorted = land.slice(1).sort((a, b) => a - b);
  assert.ok(land[0] >= sorted[Math.floor(sorted.length * 0.9)], `shore ${land[0]} vs 90th ${sorted[Math.floor(sorted.length * 0.9)]}`);
});

test('bridges return a line where the ray crosses them', () => {
  const rangeM = 3 * NM;
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt: () => -40, bridges: [[-500, 2000, 500, 2000]] });
  assert.ok(out[cellOf(2000, rangeM)] > 0.8);
});

test('gain and anti-clutter sea', () => {
  const rangeM = 1.5 * NM;
  const heightAt = () => -40;
  const target = [{ e: 0, n: 1500, rcs: 0.3, size: 10, height: 3 }];
  const low = echoRay(ray(), 0, rangeM, { ...quiet, gain: 0, heightAt, targets: target });
  const high = echoRay(ray(), 0, rangeM, { ...quiet, gain: 0.6, heightAt, targets: target });
  assert.ok(low.every((v) => v === 0) && high[cellOf(1500, rangeM)] > 0, 'a weak echo needs gain');
  const rough = { ...quiet, sea: 1, rng: () => 0.9, heightAt };
  const clutter = echoRay(ray(), 0, rangeM, { ...rough, stc: 0 }).slice(0, 40).filter((v) => v > 0).length;
  const reduced = echoRay(ray(), 0, rangeM, { ...rough, stc: 1 }).slice(0, 40).filter((v) => v > 0).length;
  assert.ok(clutter > 20 && reduced < clutter / 2, `clutter cells ${clutter} → ${reduced}`);
});

test('range scales carry ring intervals that divide them', () => {
  for (const r of RADAR_RANGES) assert.ok(Math.abs(r.nm / r.rings - Math.round(r.nm / r.rings)) < 1e-9, `${r.nm}`);
});

test('a flat desert paints without holes: bumps of a few decimetres do not hide the ground behind them', () => {
  const heightAt = (e, n) => (n < 150 ? -10 : 2 + 0.5 * Math.sin(n / 30));
  const out = echoRay(ray(), 0, 1.5 * NM, { ...quiet, heightAt });
  const first = out.findIndex((v) => v > 0);
  assert.ok(first > 0 && out.slice(first).every((v) => v > 0), `${out.slice(first).filter((v) => !v).length} dark cells inland`);
});

test('land and targets below the radar horizon or behind a ridge are not painted', () => {
  const rangeM = 24 * NM;
  // Low coast (7 m echo top) 30 km off: beyond the 10 m antenna's horizon for that height.
  const far = echoRay(ray(), 0, rangeM, { ...quiet, antenna: 10, heightAt: (e, n) => (n > 30000 ? 1 : -30) });
  assert.ok(far.every((v) => v === 0), 'low coast beyond the horizon');
  // The same coast at 15 km is within it.
  const near = echoRay(ray(), 0, rangeM, { ...quiet, antenna: 10, heightAt: (e, n) => (n > 15000 ? 1 : -30) });
  assert.ok(near.some((v) => v > 0.5), 'low coast inside the horizon');
  // An 8 m target 2 km off, behind a 100 m ridge at 400–600 m, is hidden; without the ridge it shows.
  const r2 = 3 * NM, target = { e: 0, n: 2000, rcs: 1, size: 60, height: 8 };
  const ridge = (e, n) => (n > 400 && n < 600 ? 100 : -30);
  const hidden = echoRay(ray(), 0, r2, { ...quiet, antenna: 10, heightAt: ridge, targets: [target] });
  assert.equal(hidden[cellOf(2000, r2)], 0, 'target in the ridge shadow');
  const open = echoRay(ray(), 0, r2, { ...quiet, antenna: 10, heightAt: () => -30, targets: [target] });
  assert.ok(open[cellOf(2000, r2)] > 0.5, 'target in the open');
});

test('a buoy close aboard is painted at every range scale', () => {
  for (const nm of [1.5, 6, 12]) {
    const rangeM = nm * NM;
    const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt: () => -30, buoys: [{ e: 0, n: 40, rcs: 0.45, size: 4, height: 4 }] });
    assert.ok(out[cellOf(40, rangeM)] > 0, `buoy at 40 m on the ${nm} NM scale`);
  }
});

test('rain paints clutter near the ship that the rain control thins out, and weakens echoes behind it', () => {
  const rangeM = 3 * NM;
  const lit = (out, from, to) => { let n = 0; for (let c = cellOf(from, rangeM); c < cellOf(to, rangeM); c++) if (out[c] > 0) n++; return n; };
  const seeded = () => { let x = 7; return () => ((x = (x * 16807) % 2147483647) / 2147483647); };
  const env = (rain, ftc, rng = seeded()) => ({ ...quiet, gain: 0.5, rng, heightAt: () => -40, rain, ftc });   // no receiver noise
  const sweep = (rain, ftc, from = 0, to = rangeM) => {
    let n = 0;
    const rng = seeded();
    for (let b = 0; b < 360; b += 10) n += lit(echoRay(ray(), b, rangeM, env(rain, ftc, rng)), from, to);
    return n;
  };
  // Dry: open sea with no sea clutter paints nothing.
  assert.equal(sweep(0, 0), 0);
  // Heavy rain: a speckle, densest near the ship; rain gives less; the rain control thins it out.
  const heavy = sweep(1, 0), light = sweep(0.5, 0), ftc = sweep(1, 1);
  assert.ok(heavy > 0 && light < heavy, `rain ${light} < heavy ${heavy}`);
  assert.ok(ftc < heavy * 0.2, `full FTC ${ftc} vs ${heavy}`);
  const near = sweep(1, 0, 0, 1500), far = sweep(1, 0, 4000, 5500);
  assert.ok(near > 1.5 * far, `denser near the ship: ${near} vs ${far}`);
  // Never a solid screen: less than half the cells near the ship.
  assert.ok(sweep(1, 0, 0, 1000) < 0.5 * 36 * (cellOf(1000, rangeM)), 'a speckle, not a solid disc');
  // A ship 5 km off in heavy rain: still painted with FTC on, but weaker than in the dry.
  const ship = { e: 0, n: 5000, rcs: 0.6, size: 150, height: 20 };
  const echo = (rain, ftcOn) => {
    const out = echoRay(ray(), 0, 6 * NM, { ...env(rain, ftcOn), targets: [ship] });
    return out[Math.floor(5000 / (6 * NM / CELLS))];
  };
  assert.ok(echo(1, 1) > 0, 'the ship stays on the screen with FTC');
  assert.ok(echo(1, 1) < echo(0, 0), `rain and FTC weaken the echo: ${echo(1, 1)} < ${echo(0, 0)}`);
  assert.ok(RAIN_GUIDE.ftcCut < 1 && RAIN_GUIDE.ftcTargetCut < RAIN_GUIDE.ftcCut);
});

test('rain lowers the chance of a plot for a small craft near the ship', () => {
  const own = { e: 0, n: 0, heading: 0, spec: { L: 200, B: 32, D: 20, T: 10 } };
  const boat = { id: 7, e: 0, n: 1500, heading: 90, spec: { L: 12, B: 4, D: 2, T: 1 } };
  const count = (rain) => {
    let seed = 1, n = 0;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 400; i++) n += radarPlots(own, [boat], { rng, seaState: 0, rain }).length;
    return n;
  };
  assert.ok(count(1) < count(0) * 0.75, `plots in heavy rain ${count(1)} vs dry ${count(0)}`);
});

test('rain costs a ship\'s solid echo few plots, and fewer near than far', () => {
  const own = { e: 0, n: 0, heading: 0, spec: { L: 200, B: 32, D: 20, T: 10 } };
  const ship = (nm) => ({ id: 8, e: 0, n: nm * NM, heading: 90, spec: { L: 180, B: 30, D: 18, T: 9 } });
  const count = (rain, nm) => {
    let seed = 1, n = 0;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2000; i++) n += radarPlots(own, [ship(nm)], { rng, seaState: 0, rain }).length;
    return n;
  };
  const near = count(1, 1) / count(0, 1), far = count(1, 6) / count(0, 6);
  assert.ok(near > 0.97, `1 nm in heavy rain: ${near.toFixed(3)} of the dry plots`);
  assert.ok(far > 0.94 && far < near + 0.01, `6 nm in heavy rain: ${far.toFixed(3)}`);
});

test('radar sectors: a fleet of 700 and 60 buoys paint the same picture, sector by sector, and the turn is cheaper', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const rangeM = 12 * NM;
  const targets = Array.from({ length: 700 }, (_, k) => {
    const r = 30 + rand() * 13 * NM, b = rand() * 2 * Math.PI;
    const spec = k % 7 ? { L: 30 + rand() * 20, B: 7, D: 4, T: 2.5, type: 'trawler' } : { L: 300, B: 45, D: 25, T: 13, type: 'container' };
    return { e: r * Math.sin(b), n: r * Math.cos(b), ...shipEcho(spec, rand() * 360) };
  });
  // Close aboard too: within a few metres of the 20 m edge, and one wider than a sector.
  targets.push({ e: 0, n: 25, ...shipEcho({ L: 300, B: 45, D: 25, T: 13, type: 'container' }, 90) });
  const buoys = Array.from({ length: 60 }, () => ({ e: (rand() - 0.5) * 20 * NM, n: (rand() - 0.5) * 20 * NM, rcs: 0.45, size: 4, height: 4 }));
  const own = { e: 0, n: 0 };
  const lists = Array.from({ length: SECTORS }, () => []);
  const sectors = sectorise(lists, own, targets, buoys, rangeM);
  const env = (extra) => {
    let s = 99;
    return { ...quiet, heightAt: () => -30, targets, buoys, own, sea: 0.6, rng: () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), ...extra };
  };
  const plain = env({}), fast = env({ sectors });
  const a = ray(), b = ray();
  for (let k = 0; k < 2880; k++) {
    const brg = (k * 0.125 + 0.0625) - 7;
    echoRay(a, brg, rangeM, plain);
    echoRay(b, brg, rangeM, fast);
    for (let c = 0; c < CELLS; c++) if (a[c] !== b[c]) assert.fail(`ray at ${brg}°, cell ${c}: ${a[c]} vs ${b[c]}`);
  }
  // A whole turn through 700 targets costs well under what it does without the sectors.
  const turn = (e) => { const t0 = performance.now(); for (let k = 0; k < 720; k++) echoRay(a, k / 2, rangeM, e); return performance.now() - t0; };
  turn(plain); turn(fast);
  let slow = Infinity, quick = Infinity;
  for (let i = 0; i < 3; i++) { slow = Math.min(slow, turn(env({}))); quick = Math.min(quick, turn(env({ sectors: sectorise(lists, own, targets, buoys, rangeM) }))); }
  assert.ok(quick < slow * 0.7, `${quick.toFixed(1)} ms with sectors, ${slow.toFixed(1)} ms without`);
});

/** A radar on a stand-in canvas (node has none): the PPI's pixels as the sweep paints them. */
function radarInNode(px = 400) {
  const images = [];
  const ctx = new Proxy({ createImageData: (w, h) => { const im = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; images.push(im); return im; } }, {
    get: (o, k) => (k in o ? o[k] : () => ({ width: 0 }))
  });
  const view = { devicePixelRatio: 1 };
  const canvas = () => ({ width: 0, height: 0, clientWidth: px, clientHeight: px, ownerDocument: { defaultView: view }, getContext: () => ctx });
  const saved = globalThis.document;
  globalThis.document = { createElement: canvas };
  const radar = createRadar(canvas());
  radar.update(0, { own: { e: 0, n: 0, heading: 0 }, heightAt: () => -50, antenna: 20, targets: [], bridges: [], buoys: [], seaState: 0, rng: () => 0.5 });
  globalThis.document = saved;
  return { radar, image: images[0] };
}

test('radar trails: true trails stay on the ground, relative ones on own ship; a fading teal behind the echo, none when off', () => {
  // `shift`: at 45 s the session's frame moves (js/rebase.js) by [de, dn], everything with it, and the radar is told.
  const run = (minutes, mode, rough = false, shift = null) => {
    const { radar, image } = radarInNode();
    radar.setRange(3);
    Object.assign(radar.state, { trails: minutes, trailMode: mode, ...(rough ? { gain: 0.8 } : {}) });
    const own = { e: 0, n: 0, heading: 0, spec: { L: 100 } };
    const still = { e: 600, n: 1200 }, mover = { e: -900, n: 700 };
    let de = 0, dn = 0;
    let seed = 7;
    const rng = rough ? () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) : () => 0.5;
    const v = 10 * 0.514444, env = { own, heightAt: () => -50, antenna: 20, bridges: [], buoys: [], seaState: 0, rng };
    for (let t = 0; t < 90; t += 0.1) {
      if (shift && !de && t >= 45) { [de, dn] = shift; radar.shiftGround(de, dn); }
      own.e = de; own.n = v * t + dn;
      still.e = 600 + de; still.n = 1200 + dn;
      mover.e = -900 + v * t + de; mover.n = 700 + dn;
      env.targets = [still, mover].map((p) => ({ e: p.e, n: p.n, ...shipEcho({ L: 80, B: 14, D: 8, T: 5 }, p === mover ? 90 : 0) }));
      radar.update(0.1, env);
    }
    const size = image.width, half = size / 2, mpp = RADAR_RANGES[3].nm * NM / half, d = image.data;
    /** Trail pixels (teal: more blue than red, not the background) in a box of the ground. */
    const count = (e0, e1, n0, n1) => {
      let c = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const e = own.e + (x + 0.5 - half) * mpp, n = own.n - (y + 0.5 - half) * mpp;
          if (e < e0 || e > e1 || n < n0 || n > n1) continue;
          const k = (y * size + x) * 4;
          if (d[k + 2] > d[k] + 20 && d[k + 2] > 40) c++;
        }
      }
      return c;
    };
    return {
      // Astern of the mover on the ground (she has gone east 463 m), and north of the still target.
      behindMover: count(mover.e - 420, mover.e - 80, mover.n - 30, mover.n + 30),
      // Where she was more than a minute ago.
      longAgo: count(mover.e - 440, mover.e - 340, mover.n - 30, mover.n + 30),
      northOfStill: count(still.e - 30, still.e + 30, still.n + 80, still.n + 420),
      all: count(-Infinity, Infinity, -Infinity, Infinity)
    };
  };
  assert.deepEqual(TRAIL_GUIDE.minutes, [0, 1, 3, 6]);
  const off = run(0, 'T'), tru = run(3, 'T'), rel = run(3, 'R'), short = run(1, 'T');
  assert.equal(off.all, 0, 'no trail when off');
  assert.ok(tru.behindMover > 40, `a true trail astern of the mover (${tru.behindMover} px)`);
  assert.ok(tru.northOfStill < 4, `none for a target that is still on the ground (${tru.northOfStill} px)`);
  assert.ok(rel.northOfStill > 40, `a relative trail for her, as own ship passes (${rel.northOfStill} px)`);
  assert.ok(tru.longAgo > 8 && short.longAgo < tru.longAgo / 3, `a 1 min trail shorter than 3 min (${short.longAgo} px against ${tru.longAgo} px over a minute astern)`);
  // Noise, new on each sweep, leaves no trail (a high gain: a speckle all over the PPI); the ship still does.
  // A move of the frame part way: the true trails stay where they were on the ground.
  const moved = run(3, 'T', false, [1234.5, -2345.25]);
  for (const k of ['behindMover', 'longAgo', 'northOfStill', 'all']) assert.ok(Math.abs(moved[k] - tru[k]) <= Math.max(3, tru[k] * 0.05), `${k}: ${moved[k]} px after a move against ${tru[k]} px`);
  const rough = run(3, 'T', true);
  assert.ok(rough.behindMover > 30, `a trail astern of the mover through the noise (${rough.behindMover} px)`);
  assert.ok(rough.all < tru.all * 3, `the noise leaves hardly any trail (${rough.all} px against ${tru.all} px without it)`);
});

test('radar trails: off then on starts afresh; hours on, a cell is not revived; at a high time factor they still form', () => {
  const v = 10 * 0.514444;
  const setup = () => {
    const { radar, image } = radarInNode();
    radar.setRange(3);
    Object.assign(radar.state, { trails: 3, trailMode: 'T' });
    const own = { e: 0, n: 0, heading: 0, spec: { L: 100 } };
    const env = { own, heightAt: () => -50, antenna: 20, bridges: [], buoys: [], seaState: 0, rng: () => 0.5, targets: [] };
    const mover = { e: -900, n: 700 };
    /** Steps (s) with the mover making 10 kn east (or none), own ship still. */
    // Eight movers round the compass at 1 NM (with `ring`), all making 10 kn east.
    const ringAt = Array.from({ length: 8 }, (_, i) => ({ e: Math.sin(i * Math.PI / 4) * NM, n: Math.cos(i * Math.PI / 4) * NM }));
    const self = {};
    const run = (steps, withMover = true) => {
      for (const dt of steps) {
        mover.e += v * dt;
        for (const p of ringAt) p.e += v * dt;
        const at = self.ring ? ringAt : [mover];
        env.targets = withMover ? at.map((p) => ({ e: p.e, n: p.n, ...shipEcho({ L: 80, B: 14, D: 8, T: 5 }, 90) })) : [];
        radar.update(dt, env);
      }
    };
    const teal = () => {
      const d = image.data;
      let c = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k + 2] > d[k] + 20 && d[k + 2] > 40) c++;
      return c;
    };
    /** One antenna turn with a still echo at (e, n), then none. */
    const blip = (e, n) => {
      env.targets = [{ e, n, ...shipEcho({ L: 80, B: 14, D: 8, T: 5 }, 90) }];
      for (let t = 0; t < 2.5; t += 0.1) radar.update(0.1, env);
    };
    return Object.assign(self, { radar, own, run, teal, blip });
  };
  const steps = (dt, seconds) => Array.from({ length: Math.round(seconds / dt) }, () => dt);
  // Off for a turn, then on: no trail comes back from before.
  const a = setup();
  a.run(steps(0.1, 90));
  assert.ok(a.teal() > 40, `a trail (${a.teal()} px)`);
  a.radar.state.trails = 0;
  a.run(steps(0.1, 3), false);
  a.radar.state.trails = 3;
  a.run(steps(0.1, 3), false);
  assert.equal(a.teal(), 0, 'none revived after off and on');
  // Away for two hours (past a 16-bit clock in tenths), then back over the same water: nothing there.
  const b = setup();
  b.run(steps(0.1, 90));
  b.own.e = 40 * NM;
  b.run([7200], false);
  b.own.e = 0;
  b.run(steps(0.1, 3), false);
  assert.equal(b.teal(), 0, 'no trail two hours on');
  // There, one sweep's echo on her old track (as noise would be) leaves none either.
  b.blip(-900 + v * 45, 700);
  b.run(steps(0.1, 3), false);
  assert.equal(b.teal(), 0, 'an old trail\'s cell takes one echo for none');
  // At x16: updates of 1.6, 1.6, 1.0 and 1.6 s (of the simulation) still correlate sweep to sweep.
  const ring = (pattern) => {
    const c = setup();
    c.ring = true;
    c.run(Array.from({ length: Math.round(96 / pattern.reduce((x, y) => x + y) * pattern.length) }, (_, i) => pattern[i % pattern.length]));
    return c.teal();
  };
  const x1 = ring([0.1]), x16 = ring([1.6, 1.6, 1.0, 1.6]);
  assert.ok(x16 > x1 * 0.6, `trails at x16 as at x1, all round (${x16} px against ${x1} px)`);
});

test('radar reset: the exercise settings go back, the page palette and data column stay', () => {
  const { radar } = radarInNode();
  Object.assign(radar.state, { range: 6, trails: 3, hlOff: true, dataColumn: true });
  radar.setPalette('day');
  radar.reset();
  assert.deepEqual([radar.state.range, radar.state.trails, radar.state.hlOff], [4, 0, false]);
  assert.deepEqual([radar.state.palette, radar.state.dataColumn], ['day', true]);
});

test('parallel index: the offset that puts a line through a point is + to starboard of the bearing', () => {
  assert.equal(PI_LINES, 4);
  // North: a point to the east is to starboard, to the west to port; along the line it is 0.
  assert.equal(piOffsetThrough(500, 0, 0), 500);
  assert.equal(piOffsetThrough(-500, 0, 0), -500);
  assert.ok(Math.abs(piOffsetThrough(0, 900, 0)) < 1e-9);
  // East: starboard is south.
  assert.ok(Math.abs(piOffsetThrough(0, -500, 90) - 500) < 1e-9);
  // 045°: a point 1000 m out on 135° is 1000 m to starboard, one on 315° 1000 m to port.
  const at = (brg, d) => [Math.sin(brg * Math.PI / 180) * d, Math.cos(brg * Math.PI / 180) * d];
  assert.ok(Math.abs(piOffsetThrough(...at(135, 1000), 45) - 1000) < 1e-9);
  assert.ok(Math.abs(piOffsetThrough(...at(315, 1000), 45) + 1000) < 1e-9);
});

test('parallel index: the PPI draws each line on its bearing at its offset, carried with own ship, and only while PI is on', () => {
  // A context that keeps every path stroked in the PI colour.
  const strokes = [];
  let path = [];
  const o = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    beginPath: () => { path = []; }, moveTo: (x, y) => path.push([x, y]), lineTo: (x, y) => path.push([x, y]),
    stroke: () => strokes.push({ style: o.strokeStyle, path }), measureText: () => ({ width: 0 })
  };
  const ctx = new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
  const view = { devicePixelRatio: 1 };
  const canvas = () => ({ width: 0, height: 0, clientWidth: 400, clientHeight: 400, ownerDocument: { defaultView: view }, getContext: () => ctx });
  const saved = globalThis.document;
  globalThis.document = { createElement: canvas };
  const radar = createRadar(canvas());
  globalThis.document = saved;
  radar.setRange(3);
  radar.setPresentation('N UP');
  const draw = (own) => { strokes.length = 0; radar.draw({ own, sensors: { hdg: own.heading, cog: own.heading, sog: 0, stw: 0 }, targets: [], tracked: [] }); };
  // The PI colour, night or day palette; every PI line is one straight stroke.
  const piLines = () => strokes.filter((x) => (x.style === '#7fa046' || x.style === '#a8dc5e') && x.path.length === 2);
  const own = { e: 1000, n: -2000, heading: 30, spec: { L: 100 } };
  const off = 0.5 * NM;
  radar.state.pi.lines[0] = { on: true, bearing: 0, offset: off };
  radar.state.pi.lines[1] = { on: true, bearing: 90, offset: -off };
  draw(own);
  assert.equal(piLines().length, 0, 'PI off: no lines');
  radar.state.pi.on = true;
  draw(own);
  const pi = piLines();
  assert.equal(pi.length, 2);
  // The PPI's own-ship point and scale, from the radar's own projection.
  const [cx, cy] = radar.screenOf(own.e, own.n, own);
  const [ex] = radar.screenOf(own.e + off, own.n, own);
  const k = ex - cx;
  // Line 1 on 000° at 0.5 NM starboard: a vertical at x = cx + 0.5 NM, both ends on it.
  const vertical = pi.find((x) => Math.abs(x.path[0][0] - x.path[1][0]) < 1e-6);
  assert.ok(vertical, 'a line on 000°');
  assert.ok(Math.abs(vertical.path[0][0] - (cx + k)) < 1e-6, `x ${vertical.path[0][0]} for ${cx + k}`);
  // Line 2 on 090° at 0.5 NM port: a horizontal 0.5 NM above own ship (port of east is north).
  const horizontal = pi.find((x) => Math.abs(x.path[0][1] - x.path[1][1]) < 1e-6);
  assert.ok(horizontal, 'a line on 090°');
  assert.ok(Math.abs(horizontal.path[0][1] - (cy - k)) < 1e-6, `y ${horizontal.path[0][1]} for ${cy - k}`);
  // Carried with her: she moves 300 m east, the line 1 vertical moves with her.
  draw({ ...own, e: own.e + 300 });
  const moved = piLines().filter((x) => Math.abs(x.path[0][0] - x.path[1][0]) < 1e-6);
  assert.ok(moved.length && Math.abs(moved[0].path[0][0] - (cx + k)) < 1e-6, 'drawn from own ship');
  // A line set through a point by piOffsetThrough passes through that point on the screen.
  const pt = { e: own.e + 2400, n: own.n + 900 };
  radar.state.pi.lines[2] = { on: true, bearing: 37, offset: piOffsetThrough(pt.e - own.e, pt.n - own.n, 37) };
  radar.state.pi.lines[0].on = radar.state.pi.lines[1].on = false;
  draw(own);
  const third = piLines();
  assert.equal(third.length, 1);
  const [[x0, y0], [x1, y1]] = third[0].path;
  const [px, py] = radar.screenOf(pt.e, pt.n, own);
  const cross = Math.abs((x1 - x0) * (py - y0) - (y1 - y0) * (px - x0)) / Math.hypot(x1 - x0, y1 - y0);
  assert.ok(cross < 1e-6, `${cross} px off the line`);
  // Off: none.
  radar.state.pi.on = false;
  draw(own);
  assert.equal(piLines().length, 0);
});

test('a radar SART: twelve dots outward on its bearing, arcs within a mile, rings close to it, none past its horizon', () => {
  const rangeM = 12 * NM, cell = rangeM / CELLS;
  const env = { ...quiet, heightAt: () => -50, antenna: 20, sarts: [{ e: 0, n: 3 * NM }] };
  const out = echoRay(ray(), 0, rangeM, env);
  // Runs of lit cells: twelve, 0.64 NM apart, the first just beyond it.
  const runs = [];
  for (let c = 0; c < CELLS; c++) if (out[c] > 0 && !(c > 0 && out[c - 1] > 0)) runs.push(c * cell);
  assert.equal(runs.length, SART_GUIDE.dots, runs.map((m) => (m / NM).toFixed(2)).join(' '));
  assert.ok(Math.abs(runs[0] - 3 * NM - SART_GUIDE.firstM) < 2 * cell);
  assert.ok(Math.abs(runs[1] - runs[0] - 0.64 * NM) < 2 * cell);
  // Off its bearing nothing at 3 NM; within a mile an arc reaches a few degrees off; close, a ring all round.
  const lit = (brg, n) => echoRay(ray(), brg, rangeM, { ...env, sarts: [{ e: 0, n }] }).some((v) => v > 0);
  assert.equal(lit(5, 3 * NM), false);
  assert.equal(lit(10, 0.6 * NM), true);
  assert.equal(lit(180, 0.15 * NM), true);
  assert.equal(lit(180, 0.6 * NM), false);
  // Past its range (the radio horizon of a SART a metre up, or the exercise's 8 NM) and behind land: none.
  assert.equal(echoRay(ray(), 0, 24 * NM, { ...env, sarts: [{ e: 0, n: 10 * NM }] }).some((v) => v > 0), false);
  const isle = (e, n) => (n > 1.5 * NM && n < 2 * NM ? 80 : -50);
  const behind = echoRay(ray(), 0, rangeM, { ...env, heightAt: isle });
  assert.ok(!behind.slice(Math.floor(3 * NM / cell)).some((v) => v > 0), 'hidden by the island');
});

test('a squall: rain echo all through it (thinned by the rain control), none outside it', () => {
  const rangeM = 6 * NM, cell = rangeM / CELLS;
  let k = 0;
  const env = { ...quiet, heightAt: () => -50, antenna: 20, rng: () => ((k = (k * 9301 + 49297) % 233280) / 233280), squalls: [{ kind: 'squall', e: 0, n: 3 * NM, heading: 0 }] };
  const out = echoRay(ray(), 0, rangeM, env);
  const inside = [], outside = [];
  for (let c = 0; c < CELLS; c++) (Math.abs((c + 0.5) * cell - 3 * NM) < 0.7 * NM ? inside : Math.abs((c + 0.5) * cell - 3 * NM) > 0.8 * NM ? outside : []).push(out[c]);
  const share = (a) => a.filter((v) => v > 0).length / a.length;
  assert.ok(share(inside) > 0.25, `inside ${share(inside)}`);
  assert.equal(share(outside), 0);
  const ftc = echoRay(ray(), 0, rangeM, { ...env, ftc: 1 });
  const lit = (a) => a.filter((v) => v > 0).length;
  assert.ok(lit(ftc) < lit(out) / 3, `${lit(ftc)} of ${lit(out)}`);
});

test('off-centred: own ship is moved on the PPI, no further than two thirds out; ranges, bearings and the picture go with her', () => {
  const { radar, image } = radarInNode();
  const own = { e: 0, n: 0, heading: 0, spec: { L: 100 } };
  radar.setRange(3);
  radar.setPresentation('N UP');
  const rangeM = RADAR_RANGES[3].nm * NM, size = image.width;
  // A ship 1.4 range scales north of her: off a centred picture, on one with own ship well down it.
  const env = { own, heightAt: () => -50, antenna: 25, bridges: [], buoys: [], seaState: 0, rng: () => 0.5, targets: [{ e: 0, n: 1.4 * rangeM, ...shipEcho({ L: 300, B: 45, D: 25, T: 10 }, 90) }] };
  const turn = () => { for (let t = 0; t < 2.6; t += 0.1) radar.update(0.1, env); };
  /** Lit pixels in a box round a point of the canvas (CSS px, the canvas 400 square). */
  const lit = ([x, y]) => {
    const pad = (400 - size) / 2, d = image.data;
    let c = 0;
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
      const px = Math.round(x - pad) + i, py = Math.round(y - pad) + j;
      if (px >= 0 && py >= 0 && px < size && py < size && d[(py * size + px) * 4 + 1] > 60) c++;
    }
    return c;
  };
  const at = () => radar.screenOf(0, 1.4 * rangeM, own);
  turn();
  assert.equal(radar.measure(...at(), own), null, 'off the PPI');
  const [cx, cy] = radar.screenOf(0, 0, own);
  radar.setOffCentre(0, 2);
  assert.ok(Math.abs(radar.state.offCentre.y - OFF_MAX) < 1e-9 && OFF_MAX >= 0.5 && OFF_MAX <= 0.75, 'MSC.192(79): 50 to 75 % of the radius');
  const [sx, sy] = radar.screenOf(0, 0, own);
  assert.ok(sx === cx && Math.abs(sy - cy - OFF_MAX * radar.radius) <= 1, `${sy - cy} px down`);
  turn();
  const m = radar.measure(...at(), own);
  assert.ok(Math.abs(m.range / (1.4 * rangeM) - 1) < 1e-6 && Math.min(m.bearing, 360 - m.bearing) < 1e-6, JSON.stringify(m));
  assert.ok(lit(at()) > 5, `her echo is painted there (${lit(at())} px)`);
  // Dragged a little further over, the picture goes with it before the antenna has been round again.
  radar.hold(true);
  radar.setOffCentre(0.2, 0.6);
  radar.update(0, env);
  radar.hold(false);
  radar.update(0, env);
  assert.ok(lit(at()) > 5, `the echo is carried along (${lit(at())} px)`);
  // Let go near the centre: at it.
  radar.setOffCentre(0.02, -0.03);
  radar.hold(false);
  assert.deepEqual(radar.state.offCentre, { x: 0, y: 0 });
  assert.deepEqual(radar.screenOf(0, 0, own), [cx, cy]);
  // OFF CENT: head up, her head has the length of the picture; a new run starts at the centre.
  radar.setPresentation('H UP');
  radar.lookAhead({ ...own, heading: 70 });
  assert.ok(Math.abs(radar.state.offCentre.x) < 1e-9 && Math.abs(radar.state.offCentre.y - OFF_MAX) < 1e-9);
  radar.setPresentation('N UP');
  radar.lookAhead({ ...own, heading: 90 });
  assert.ok(Math.abs(radar.state.offCentre.x + OFF_MAX) < 1e-9 && Math.abs(radar.state.offCentre.y) < 1e-9);
  radar.reset();
  assert.deepEqual(radar.state.offCentre, { x: 0, y: 0 });
});
