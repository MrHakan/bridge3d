import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_OBJECTS, SAR_GUIDE, leewayKn, leewayDirections, driftDatum, probableError, searchArea } from '../js/sar.js';

// The sim's knot (js/colreg/sim-core.js), to 6 places: worked figures agree to 1e-5.
const NM = 1852, KN = 0.514444;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('SAR leeway: the tables\' worked case, a person in the water in 20 kn is 0.29 kn', () => {
  // AMSA NATSAR Manual 3.5.50: Lw = 0.011 × 20 + 0.07 = 0.29 kt.
  near(leewayKn('piw', 20), 0.29, 1e-9, 'PIW');
  near(leewayKn('raft', 20), 0.042 * 20 + 0.03, 1e-9, 'liferaft');
  // A negative modifier in light air leaves her where she is, not drifting up wind.
  assert.equal(leewayKn('capsule', 1), 0);
  // A drogue slows a raft; deep ballast and a drogue slower still.
  assert.ok(leewayKn('raft', 25) > leewayKn('raft-drogue', 25) && leewayKn('raft-drogue', 25) > leewayKn('raft-ballast-drogue', 25));
  for (const [id, o] of Object.entries(SEARCH_OBJECTS)) assert.ok(o.label && o.div > 0 && o.div <= 48 && o.m > 0, id);
  assert.throws(() => leewayKn('dinghy', 10), /unknown search object/);
  assert.deepEqual(leewayDirections('piw', 270), { down: 90, left: 60, right: 120 });
  assert.deepEqual(leewayDirections('raft', 10), { down: 190, left: 162, right: 218 });
});

test('SAR datum: a person in the water 3 h in 20 kn from the west, no current, worked by hand', () => {
  const d = driftDatum({ lkp: { e: 1000, n: 2000 }, hours: 3, object: 'piw', windKn: 20, windFrom: 270 });
  // 0.29 kn × 3 h = 0.87 NM, on 060° and 120°.
  const s = 0.87 * NM;
  near(d.left.e, 1000 + s * Math.sin(Math.PI / 3), 0.01, 'left e');
  near(d.left.n, 2000 + s * Math.cos(Math.PI / 3), 0.01, 'left n');
  near(d.right.n, 2000 - s * Math.cos(Math.PI / 3), 0.01, 'right n');
  near(d.datum.e, 1000 + s * Math.sin(Math.PI / 3), 0.01, 'datum e');
  near(d.datum.n, 2000, 0.01, 'datum n');
  near(d.driftNm, 0.87, 1e-5, 'drift');
  near(d.divergenceNm, 0.87, 1e-5, 'divergence (an equilateral triangle)');
  // De = 0.3 × 0.87 = 0.261; E = √(0.261² + 0.1² + 0.1²) = 0.2968.
  near(probableError(d), Math.sqrt(0.261 ** 2 + 0.02), 1e-5, 'E');
  near(probableError({ ...d, cf: SAR_GUIDE.cfKnown }), Math.sqrt((0.125 * 0.87) ** 2 + 0.02), 1e-5, 'E, drift well known');
  // The area: E either side of the two datums along the line between them (due south), 2E wide.
  const E = probableError(d), a = searchArea(d);
  near(a.axis, 180, 1e-6, 'axis');
  near(a.lengthNm, 0.87 + 2 * E, 1e-5, 'length');
  near(a.widthNm, 2 * E, 1e-6, 'width');
  assert.equal(a.corners.length, 4);
  const side = (i, j) => Math.hypot(a.corners[j].e - a.corners[i].e, a.corners[j].n - a.corners[i].n) / NM;
  near(side(0, 1), a.lengthNm, 1e-6, 'side 1');
  near(side(1, 2), a.widthNm, 1e-6, 'side 2');
});

test('SAR datum: a liferaft in a 1 kn south-going stream and 20 kn from the north, 2 h', () => {
  const current = () => [0, -1 * KN];
  const d = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current });
  // Leeway 0.87 kn on 152° and 208°, plus the stream: each datum 2 h of the vector sum.
  const lw = 0.87, a = 28 * Math.PI / 180;
  const ve = lw * Math.sin(a), vn = -1 - lw * Math.cos(a);
  near(d.right.e, -ve * 2 * NM, 0.05, 'right e');
  near(d.left.e, ve * 2 * NM, 0.05, 'left e');
  near(d.datum.n, vn * 2 * NM, 0.05, 'datum n');
  near(d.driftNm, 2 * Math.hypot(ve, vn), 1e-5, 'drift');
  // A stream that changes along her way: twice as strong 1 NM south of the LKP, she goes further.
  const shear = (e, n) => [0, -KN * (1 + Math.min(1, Math.max(0, -n / NM)))];
  const s = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current: shear });
  assert.ok(s.datum.n < d.datum.n - 0.5 * NM, `${s.datum.n} vs ${d.datum.n}`);
  // Steps of 5 min and of 1 min agree within a few metres.
  const f = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current: shear, stepH: 1 / 60 });
  near(f.datum.n, s.datum.n, 5, 'step size');
});
