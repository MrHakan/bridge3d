import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFleetAgents, trackAt, trackRoute, AGENT_GUIDE } from '../js/fleet-agents.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { KN, NM, closestApproach, shipsCollide } from '../js/colreg/sim-core.js';
import { createAis, AIS_GUIDE } from '../js/ais.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const zhoushan = load('zhoushan');

/** Open sea everywhere, or with a square island 4 km across at the origin. */
const sea = () => true;
const island = (e, n) => Math.abs(e) > 2000 || Math.abs(n) > 2000;

/** The traffic, as much of it as the agents use: add, remove and byId. */
function stubTraffic() {
  const ships = [], byId = new Map();
  let next = 1;
  return {
    ships,
    add(s) { s.id = next++; ships.push(s); byId.set(s.id, s); return s; },
    remove(id) { const s = byId.get(id); if (!s) return false; s.alive = false; byId.delete(id); ships.splice(ships.indexOf(s), 1); return true; },
    byId: (id) => byId.get(id)
  };
}
const own = (e, n, heading = 0, kn = 12) => ({ e, n, heading, speed: kn * KN, spec: { L: 200, B: 32 } });

test('fleet agents: the racetrack is closed and smooth, a pair 200 m abeam the whole way round', () => {
  const g = { ce: 1000, cn: -500, ux: Math.sin(0.6), uy: Math.cos(0.6), Ls: 2000, R: 300, v: 3.5 * KN, phase: 0 };
  g.nx = g.uy; g.ny = -g.ux; g.h = 0.6 * 180 / Math.PI;
  g.P = 2 * g.Ls + 2 * Math.PI * g.R;
  const a = {}, b = {}, c = {}, port = {}, stbd = {};
  const dt = 2;
  for (let t = 0; t < g.P / g.v; t += 37) {
    trackAt(g, t, 0, a);
    trackAt(g, t + dt, 0, b);
    // Moving at her speed along the track, heading the way she goes.
    const run = Math.hypot(b.e - a.e, b.n - a.n);
    assert.ok(Math.abs(run - g.v * dt) < 0.01, `${run} m in ${dt} s`);
    const go = Math.atan2(b.e - a.e, b.n - a.n) * 180 / Math.PI;
    assert.ok(Math.abs(((go - a.heading + 540) % 360) - 180) < 1, `heading ${a.heading} going ${go}`);
    trackAt(g, t + g.P / g.v, 0, c);
    assert.ok(Math.hypot(c.e - a.e, c.n - a.n) < 1e-6, 'round once, back where she was');
    trackAt(g, t, -100, port);
    trackAt(g, t, 100, stbd);
    assert.ok(Math.abs(Math.hypot(port.e - stbd.e, port.n - stbd.n) - 200) < 1e-6, 'a pair 200 m apart');
    assert.equal(port.heading, stbd.heading);
    // Each at her own speed: the inner of the pair slower round the ends, the outer faster.
    for (const [off, now] of [[-100, port], [100, stbd]]) {
      const later = trackAt(g, t + 0.1, off, {});
      const ran = Math.hypot(later.e - now.e, later.n - now.n) / 0.1;
      assert.ok(Math.abs(ran - now.speed) < 0.01 * g.v, `off ${off}: ${ran.toFixed(3)} m/s run, ${now.speed.toFixed(3)} reported`);
    }
  }
  // The traffic's route for it: every point on the track, and she heads for the next one.
  const t = 600, { route, wp } = trackRoute(g, t, 100);
  trackAt(g, t, 100, a);
  for (const [e, n] of route) {
    let d = Infinity;
    for (let s = 0; s < g.P; s += 2) { trackAt({ ...g, phase: s, v: 0 }, 0, 100, b); d = Math.min(d, Math.hypot(b.e - e, b.n - n)); }
    assert.ok(d < 2, `route point ${d.toFixed(2)} m off the track`);
  }
  const ahead = route[wp];
  const brg = Math.atan2(ahead[0] - a.e, ahead[1] - a.n) * 180 / Math.PI;
  assert.ok(Math.abs(((brg - a.heading + 540) % 360) - 180) < 60, 'the next point is ahead of her');
});

test('fleet agents: the same seed and time give the same fleet, however the stations got there', () => {
  const a = createFleetAgents({ seed: 11, water: sea, density: 'heavy' });
  const b = createFleetAgents({ seed: 11, water: sea, density: 'heavy' });
  const oa = own(0, 0), ob = own(0, 0), ta = stubTraffic(), tb = stubTraffic();
  // One steps a quarter of a second at a time for ten minutes; the other looks once, at the end.
  for (let t = 0; t <= 600; t += STEP) a.step(t, oa, ta, STEP);
  b.step(600, ob, tb, 1);
  const pos = (w, tr) => new Map([...w.visible, ...tr.ships.map((s) => ({ ...s, id: s.agent }))].map((m) => [m.id, m]));
  const pa = pos(a, ta), pb = pos(b, tb);
  assert.ok(pa.size > 300, `${pa.size} craft`);
  let same = 0;
  for (const [id, m] of pb) {
    const n = pa.get(id);
    if (!n || m.tierB !== true || n.tierB !== true) continue;
    assert.ok(Math.abs(m.e - n.e) < 1e-6 && Math.abs(m.n - n.n) < 1e-6 && Math.abs(m.heading - n.heading) < 1e-9, `agent ${id}`);
    assert.equal(m.spec.name, n.spec.name);
    assert.equal(m.ais?.mmsi, n.ais?.mmsi);
    same++;
  }
  assert.ok(same > 300, `${same} compared`);
  // Another seed, another fleet.
  const c = createFleetAgents({ seed: 12, water: sea, density: 'heavy' });
  c.step(600, own(0, 0), stubTraffic(), 1);
  assert.ok(c.visible.filter((m) => pa.has(m.id) && Math.abs(pa.get(m.id).e - m.e) < 1).length < 10);
});

test('fleet agents: a cell\'s groups lie inside it, in water, clear of each other and of her start', () => {
  const keep = [[0, 0]];
  const w = createFleetAgents({ seed: 4, water: island, density: 'heavy', keep });
  const C = AGENT_GUIDE.cellM, at = {};
  let groups = 0;
  for (let cx = -3; cx <= 2; cx++) {
    for (let cy = -3; cy <= 2; cy++) {
      const { groups: gs } = w.cell(cx, cy);
      assert.deepEqual(w.cell(cx, cy).groups, gs, 'drawn once');
      groups += gs.length;
      for (const g of gs) {
        for (const m of g.members) {
          for (let s = 0; s < (g.P || 1); s += 50) {
            trackAt({ ...g, phase: s, v: 0 }, 0, m.off, at);
            assert.ok(at.e >= cx * C && at.e <= cx * C + C && at.n >= cy * C && at.n <= cy * C + C, 'inside her cell');
            assert.ok(island(at.e, at.n), 'off the island');
            assert.ok(Math.hypot(at.e, at.n) > AGENT_GUIDE.keepM, 'clear of her start');
          }
        }
        if (g.kind === 'nets') {
          const end = [g.ce + Math.sin(g.gear.bearing * Math.PI / 180) * g.gear.length, g.cn + Math.cos(g.gear.bearing * Math.PI / 180) * g.gear.length];
          assert.ok(island(...end) && Math.hypot(...end) > AGENT_GUIDE.keepM, 'nets in water, clear of her');
        }
      }
    }
  }
  assert.ok(groups > 60, `${groups} groups`);
  // Kinds and gear as the traffic's fleet (js/fishing.js).
  const all = [...w.cell(0, 1).groups, ...w.cell(1, 0).groups, ...w.cell(-2, -2).groups];
  for (const g of all) {
    for (const m of g.members) {
      assert.match(m.spec.name, /^ZHE[A-Z]+YU \d{5}$/);
      assert.ok(m.fleet && m.holdsCourse && m.tierB && m.gear);
      if (g.kind === 'pair') assert.equal(g.members.find((x) => x.id === m.pair).pair, m.id);
      if (g.kind === 'nets') { assert.equal(m.status, 'fishing'); assert.equal(m.entryId, 'fishing-other-gear-150m'); assert.equal(g.v, 0); }
      else { assert.equal(m.status, 'trawling'); assert.equal(m.entryId, 'fishing-trawling'); }
      if (m.ais) assert.ok(String(m.ais.mmsi).startsWith('412'));
    }
  }
});

test('fleet agents: the nearest join the traffic, a pair together, never more than 24, and leave beyond 4 NM', () => {
  const w = createFleetAgents({ seed: 2, water: sea, density: 'heavy' });
  const tr = stubTraffic(), o = own(0, 0, 0, 14);
  let most = 0, joined = 0, left = 0;
  const was = new Set();
  for (let t = 0; t <= 3600; t += 1) {
    // She makes 14 kn north; the traffic's fleet keeps her pace on its own tracks (the stub does not move it).
    o.n += o.speed;
    w.step(t, o, tr, 1);
    const fishing = tr.ships.filter((s) => s.fleet);
    most = Math.max(most, fishing.length);
    assert.ok(fishing.length <= AGENT_GUIDE.tierA, `${fishing.length} fishing vessels in the traffic`);
    assert.equal(w.tierA, fishing.length);
    for (const s of fishing) {
      if (!was.has(s.id)) {
        joined++;
        const m = w.promoted.size && [...w.promoted.keys()].flatMap((g) => g.members).find((x) => x.id === s.agent);
        assert.ok(m, 'from an agent');
        assert.deepEqual(s.spec, m.spec, 'the same hull and name');
        assert.notEqual(s.spec, m.spec, 'a copy: the traffic renaming its own does not rename the agent');
        assert.equal(s.ais, m.ais, 'the same transponder');
        if (s.pair !== undefined) assert.equal(tr.byId(s.pair).pair, s.id, 'her pair in the traffic with her');
      }
    }
    for (const id of was) if (!tr.byId(id)) left++;
    was.clear();
    for (const s of fishing) was.add(s.id);
    // In the traffic means not shown on its track as well.
    for (const m of w.visible) assert.ok(!fishing.some((s) => s.agent === m.id));
    // Every craft within 2.5 NM is in the traffic, unless the traffic is full.
    if (fishing.length + 2 <= AGENT_GUIDE.tierA) assert.ok(w.visible.every((m) => Math.hypot(m.e - o.e, m.n - o.n) >= AGENT_GUIDE.promoteNm * NM - 5 * 14 * KN), 'near ones joined');
    for (const s of fishing) assert.ok(Math.hypot(s.e - o.e, s.n - o.n) < AGENT_GUIDE.demoteNm * NM + 60 || tr.byId(s.id), 'far ones left');
  }
  assert.ok(most >= 10, `at most ${most}`);
  assert.ok(joined > 30 && left > 20, `${joined} joined, ${left} left`);
});

test('fleet agents: 400 craft inside the step budget', () => {
  // Denser than the grounds' average, so the cap of 400 is full.
  const w = createFleetAgents({ seed: 9, water: sea, density: 'heavy', cap: 400, guide: { ...AGENT_GUIDE, perNm2: 1.5 } });
  const tr = stubTraffic(), o = own(0, 0, 45, 14);
  w.step(0, o, tr, 1);
  assert.equal(w.visible.length + w.tierA >= 380, true, `${w.visible.length} + ${w.tierA}`);
  // Ten minutes in three timed spells; the quickest spell is the cost, the others carry a shared
  // runner's stalls.
  let ms = Infinity, t = STEP;
  for (const end of [200, 400, 600]) {
    const t0 = performance.now();
    let n = 0;
    for (; t <= end; t += STEP, n++) {
      o.e += Math.sin(Math.PI / 4) * o.speed * STEP; o.n += Math.cos(Math.PI / 4) * o.speed * STEP;
      w.step(t, o, tr, STEP);
    }
    ms = Math.min(ms, (performance.now() - t0) / n);
  }
  assert.ok(w.visible.length <= 400);
  // The sim's step budget at ×16 is 1000 / 64 ms; the agents take a small part of it.
  assert.ok(ms < 0.5, `${ms.toFixed(3)} ms per step`);
});

test('fleet agents: in the Zhoushan grounds, on AIS and the radar, the nearest in the traffic', () => {
  const s = createSession(zhoushan, { seed: 5, density: 'heavy' });
  const a = s.agents;
  assert.ok(a, 'the fleet\'s agents');
  assert.ok(a.visible.length > 100, `${a.visible.length} on their tracks`);
  const fishing = s.traffic.ships.filter((t) => t.fleet);
  assert.ok(fishing.length > 0 && fishing.length <= AGENT_GUIDE.tierA);
  assert.ok(fishing.every((t) => t.agent > 1e9), 'from the agents');
  assert.equal(a.tierA, fishing.length);
  for (const m of a.visible) assert.ok(Math.hypot(m.e - s.own.e, m.n - s.own.n) <= AGENT_GUIDE.radiusNm * NM);
  for (let t = 0; t < 120; t += STEP) s.step(STEP);
  // On AIS under China's MID, Tier B as well as Tier A.
  const tierB = new Set(a.visible.filter((m) => m.ais).map((m) => m.ais.mmsi));
  const ais = s.aisTargets().filter((x) => tierB.has(x.mmsi));
  assert.ok(ais.length > 20, `${ais.length} agents on AIS`);
  // Radar plots from them.
  assert.ok(s.plots.some((p) => p.source > 1e9 && a.visible.some((m) => m.id === p.source)), 'radar plots from agents');
  // A vessel that joins the traffic keeps her MMSI: one AIS target, not two.
  const mmsis = s.aisTargets().map((x) => x.mmsi);
  assert.equal(new Set(mmsis).size, mmsis.length);
  // Through the fleet the traffic's fishing vessels stay within the cap, and the run goes on.
  let most = 0;
  for (let t = 0; t < 900 && !s.result; t += STEP) { s.step(STEP); most = Math.max(most, s.traffic.ships.filter((x) => x.fleet).length); }
  assert.ok(most <= AGENT_GUIDE.tierA, `${most}`);
  // Other areas, familiarisation: no agents.
  assert.equal(createSession(load('istanbul'), { seed: 5 }).agents, null);
  assert.equal(createSession(zhoushan, { seed: 5, familiarise: true }).agents, null);
  // A phone shows fewer: the nearest of the same fleet.
  const phone = createSession(zhoushan, { seed: 5, density: 'heavy', fleetCap: 60 });
  assert.ok(phone.agents.visible.length <= 60);
  const desk = new Map(createSession(zhoushan, { seed: 5, density: 'heavy' }).agents.visible.map((m) => [m.id, m]));
  for (const m of phone.agents.visible) assert.ok(desk.has(m.id) && Math.abs(desk.get(m.id).e - m.e) < 1e-6, 'the same craft');
});

test('fleet agents: in the traffic on her own track: a pair 200 m abeam through the turns, her name kept, no jump on leaving', () => {
  for (const seed of [5, 8]) {
    const s = createSession(zhoushan, { seed, density: 'heavy' });
    const a = s.agents;
    const last = new Map();
    let pairs = 0, turning = 0, left = 0;
    for (let t = 0; t < 1500 && !s.result; t += STEP) {
      s.step(STEP);
      for (const [g, ships] of a.promoted) {
        for (let j = 0; j < ships.length; j++) {
          const ship = ships[j], m = g.members[j];
          const want = trackAt(g, s.time, m.off, {});
          assert.ok(Math.hypot(ship.e - want.e, ship.n - want.n) < 0.5, `${ship.spec.name} off her track`);
          assert.equal(ship.spec.name, m.spec.name, 'the fleet\'s name, rejoining or not');
          last.set(m.id, [ship.e, ship.n, s.time]);
        }
        if (ships.length === 2) {
          pairs++;
          assert.ok(Math.abs(Math.hypot(ships[0].e - ships[1].e, ships[0].n - ships[1].n) - 200) < 0.5, 'a pair 200 m abeam');
          if (Math.abs(ships[0].speed - ships[1].speed) > 0.1) turning++;
        }
      }
      // Back on her track: from where she was in the traffic, at her speed.
      for (const m of a.visible) {
        const was = last.get(m.id);
        if (!was || was[2] !== s.time - STEP) continue;
        left++;
        assert.ok(Math.hypot(m.e - was[0], m.n - was[1]) < 6 * STEP + 0.5, `${m.spec.name} jumped leaving the traffic`);
      }
    }
    assert.ok(pairs > 100 && turning > 10, `${pairs} pair steps, ${turning} in a turn`);
    assert.ok(left > 0, 'some left the traffic');
  }
});

test('fleet agents: MMSIs are one to a craft across the grounds, and two transmitters never share a target', () => {
  const w = createFleetAgents({ seed: 24, water: sea, density: 'heavy' });
  const seen = new Map();
  let n = 0;
  for (let cx = -12; cx <= 12; cx++) {
    for (let cy = -12; cy <= 12; cy++) {
      for (const g of w.cell(cx, cy).groups) {
        for (const m of g.members) {
          if (!m.ais) continue;
          n++;
          assert.ok(!seen.has(m.ais.mmsi), `${m.ais.mmsi}: ${m.spec.name} and ${seen.get(m.ais.mmsi)}`);
          seen.set(m.ais.mmsi, m.spec.name);
          assert.ok(m.ais.mmsi >= 412700000 && m.ais.mmsi < 413000000);
        }
      }
    }
  }
  assert.ok(n > 3000, `${n} transponders`);
  // A ship of the traffic drawn with a craft's number: the later one takes the next free number.
  const ais = createAis({ seed: 1, guide: { ...AIS_GUIDE, lossRate: 0 } });
  const st = { mmsi: 412700123, cls: 'A', callsign: '', name: 'A', type: 'Fishing', dims: { a: 12, b: 18, c: 3, d: 3 }, length: 30, beam: 6, draught: 2, hasHeading: true, hasRot: false };
  const craft = { id: 1e9 + 5, e: 1000, n: 0, heading: 0, speed: 0, status: 'fishing', spec: { type: 'trawler', L: 30, B: 6, D: 4, T: 2 }, ais: st };
  const other = { ...craft, id: 7, e: -3000, ais: { ...st, name: 'B' } };
  // The craft back in the traffic under a traffic id keeps her number.
  const back = { ...craft, id: 8, agent: 1e9 + 5, e: 1200 };
  const o = { e: 0, n: 0, spec: { L: 200, B: 32, D: 20, T: 10 } };
  for (let t = 0; t < 60; t++) ais.step(t, o, [craft, other]);
  for (let t = 60; t < 120; t++) ais.step(t, o, [back, other]);
  assert.equal(ais.targets.get(412700123).static.name, 'A');
  assert.equal(ais.targets.get(412700124).static.name, 'B');
  assert.ok(Math.abs(ais.targets.get(412700123).report.e - 1200) < 60, 'hers, from the traffic');
});

test('fleet agents: the nearest take the traffic\'s places from further ones; none starts on a ship; a craft struck is in the debrief', () => {
  // Room in the traffic for 6, so it is full all the way.
  const G = { ...AGENT_GUIDE, tierA: 6 };
  const w = createFleetAgents({ seed: 11, water: sea, density: 'heavy', guide: G });
  const tr = stubTraffic(), o = own(0, 0, 0, 12);
  let full = 0;
  for (let t = 0; t <= 1800; t += 1) {
    o.n += o.speed;
    w.step(t, o, tr, 1);
    if (w.tierA + 2 > G.tierA) full++;
    // A craft on her track inside 1 NM while the traffic holds one more than 1 NM + swapM further out
    // that she is not closing: locked out.
    const close = w.visible.filter((m) => Math.hypot(m.e - o.e, m.n - o.n) < NM);
    if (!close.length || t % 1) continue;
    const nearest = Math.min(...close.map((m) => Math.hypot(m.e - o.e, m.n - o.n)));
    for (const [, ships] of w.promoted) {
      const d = Math.min(...ships.map((x) => Math.hypot(x.e - o.e, x.n - o.n)));
      const closing = ships.some((x) => { const c = closestApproach(o, x); return c.cpa < NM && c.tcpa > 0 && c.tcpa < 720; });
      assert.ok(d < nearest + NM / 2 + 2 * 12 * KN + 50 || closing, `at ${t} s: a craft at ${nearest.toFixed(0)} m on her track, one at ${d.toFixed(0)} m in the traffic`);
    }
  }
  assert.ok(full > 100, `the traffic full for ${full} s`);
  // No craft lies on a ship of the traffic as the run starts.
  for (const seed of [28, 5]) {
    const s = createSession(zhoushan, { seed, density: 'heavy' });
    for (const t of s.traffic.ships) {
      for (const m of [...s.agents.visible, ...s.traffic.ships.filter((x) => x.fleet)]) {
        if (m !== t && !t.fleet) assert.ok(!shipsCollide(t, m), `${t.spec.name} on ${m.spec.name} at the start`);
      }
    }
  }
  // Put her on a craft on its track: the run ends in a collision with it, in the debrief by name.
  const s = createSession(zhoushan, { seed: 5, density: 'heavy', fleetCap: 400 });
  s.step(STEP);
  const m = s.agents.visible.find((x) => x.speed > 0);
  s.own.e = m.e; s.own.n = m.n;
  s.step(STEP);
  assert.match(JSON.stringify(s.result), /collision/i);
  assert.ok(s.encounters.list.some((c) => c.collided && c.name === m.spec.name), 'the craft struck, in the encounters');
  assert.equal(s.stats.closestName, m.spec.name);
});

test('fleet agents: a craft made anew under the same id (her water left and come back to) reports from where she is now', () => {
  const ais = createAis({ seed: 1 });
  const st = { mmsi: 412000001, cls: 'A', callsign: '', name: 'ZHEPUYU 10001', type: 'Fishing', dims: { a: 12, b: 18, c: 3, d: 3 }, length: 30, beam: 6, draught: 2, hasHeading: true, hasRot: false };
  const craft = (e) => ({ id: 1e9 + 5, e, n: 0, heading: 0, speed: 0, status: 'trawling', spec: { type: 'trawler', L: 30, B: 6, D: 4, T: 2 }, ais: st });
  const o = { e: 0, n: 0, spec: { L: 200, B: 32, D: 20, T: 10 } };
  for (let t = 0; t < 60; t++) ais.step(t, o, [craft(1000)]);
  for (let t = 60; t < 120; t++) ais.step(t, o, [craft(3000)]);
  const tgt = ais.targets.get(412000001);
  assert.ok(Math.abs(tgt.report.e - 3000) < 50, `${tgt.report.e}`);
});

/** Distance between the segments a→b and c→d. */
function segGap(a, b, c, d) {
  const toSeg = (p, q, r) => {
    const dx = r[0] - q[0], dy = r[1] - q[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / L2)) : 0;
    return Math.hypot(p[0] - q[0] - dx * t, p[1] - q[1] - dy * t);
  };
  return Math.min(toSeg(a, c, d), toSeg(b, c, d), toSeg(c, a, b), toSeg(d, a, b));
}
const stringOf = (g) => {
  const b = g.gear.bearing * Math.PI / 180;
  return [[g.ce, g.cn], [g.ce + Math.sin(b) * g.gear.length, g.cn + Math.cos(b) * g.gear.length]];
};

test('stow nets: in patches, strings of 8 to 10 nets 1,000 m apart, a boat at anchor at the end, 4 to 10 markers along each', () => {
  const w = createFleetAgents({ seed: 3, water: sea, density: 'heavy' });
  const strings = [];
  let cells = 0, stowCells = 0, markers = 0, onAis = 0;
  const mmsis = new Set();
  for (let cx = -8; cx <= 7; cx++) {
    for (let cy = -8; cy <= 7; cy++) {
      cells++;
      const gs = w.cell(cx, cy).groups.filter((g) => g.kind === 'stow');
      if (gs.length) stowCells++;
      for (const g of gs) {
        assert.ok(g.gear.nets >= 8 && g.gear.nets <= 10);
        assert.ok(g.gear.length >= 7 * 60 - 1e-6 && g.gear.length <= 9 * 90 + 1e-6, `${g.gear.length} m`);
        const [m] = g.members;
        assert.equal(g.members.length, 1);
        assert.equal(m.status, 'fishing');
        assert.equal(m.speed, 0);
        assert.equal(m.entryId, 'fishing-other-gear-150m');
        assert.ok(m.spec.L >= 30 && m.spec.L <= 45);
        assert.ok(g.markers.length >= 4 && g.markers.length <= 10);
        const [a, b] = stringOf(g);
        for (const k of g.markers) {
          markers++;
          assert.ok(segGap([k.e, k.n], [k.e, k.n], a, b) < 1e-6, 'on the string');
          assert.equal(k.marker, true);
          assert.equal(k.speed, 0);
          if (!k.ais) continue;
          onAis++;
          assert.match(k.ais.name, /^(NET MARK \d+|BUOY\d+|\d+-\d+)( \d\d%)?$/);
          assert.equal(k.ais.cls, 'B');
          assert.ok(k.ais.mmsi >= 41200000 && k.ais.mmsi < 41300000, String(k.ais.mmsi));
          mmsis.add(k.ais.mmsi);
        }
        strings.push([a, b, cx, cy]);
      }
    }
  }
  assert.ok(stowCells > cells * 0.05 && stowCells < cells * 0.5, `${stowCells} of ${cells} cells on the stow-net grounds`);
  assert.ok(strings.length > 30, `${strings.length} strings`);
  assert.ok(onAis > markers * 0.35 && onAis < markers * 0.65, `${onAis} of ${markers} markers on AIS`);
  assert.equal(mmsis.size, onAis, 'one number to a marker');
  // MSA: about 1,000 m between net areas, cell to cell too.
  let least = Infinity;
  for (let i = 0; i < strings.length; i++) {
    for (let j = i + 1; j < strings.length; j++) {
      if (Math.abs(strings[i][2] - strings[j][2]) > 1 || Math.abs(strings[i][3] - strings[j][3]) > 1) continue;
      least = Math.min(least, segGap(strings[i][0], strings[i][1], strings[j][0], strings[j][1]));
    }
  }
  assert.ok(least >= AGENT_GUIDE.stowGapM, `${least.toFixed(0)} m between two strings`);
});

test('stow nets: the markers round her are on AIS as Class B craft and on the radar, never in the traffic or the rules', () => {
  const s = createSession(zhoushan, { seed: 8, density: 'heavy' });
  for (let t = 0; t < 120; t += STEP) s.step(STEP);
  const mk = s.agents.markers;
  assert.ok(mk.length > 20, `${mk.length} markers`);
  for (let i = 1; i < mk.length; i++) assert.ok(mk[i].range >= mk[i - 1].range, 'nearest first');
  assert.ok(mk.length <= AGENT_GUIDE.markersMax && mk.at(-1).range <= AGENT_GUIDE.markerNm * NM);
  const heard = [...s.ais.targets.values()].filter((t) => mk.some((k) => k.ais?.mmsi === t.mmsi));
  assert.ok(heard.length > 5, `${heard.length} markers heard`);
  for (const t of heard) { assert.equal(t.static.cls, 'B'); assert.equal(t.report.hdg, null); assert.ok(t.report.sog < 0.5); }
  assert.ok(s.plots.some((p) => p.source >= 3e9), 'a marker on the radar');
  assert.ok(!s.traffic.ships.some((t) => t.marker), 'no marker in the traffic');
  assert.ok(!s.agents.withTraffic(s.traffic.ships).some((t) => t.marker), 'nor among the craft');
});
