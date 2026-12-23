import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { BONES, HAND, JOINTS, pieceJob } from '../js/people-shape.js';
import {
  OUTFITS, POSE_SIZE, PACE_M, createPeople, shapeOf, workOnPeople, newPose, standPose, walkPose, shakePose, ladderPose, boardPose, helmPose, kneelPose, sitPose, liePose, floatPose
} from '../js/people3d.js';

const LADDER = { z: 0.4, half: 0.24, step: 0.33, out: 0.12, inboard: 0.12, rail: 0.38, top: 8.37 };
const people = createPeople(THREE), man = people.figure('pilot');
const place = (name) => man.joint(name, new THREE.Vector3());
/** Where a hand's grip is, by its bone. */
const grip = (i) => {
  const b = man.bones[BONES.indexOf(`hand${i ? 'R' : 'L'}`)], e = i ? -1 : 1;
  return new THREE.Vector3(HAND.f[0] * e * HAND.gripF + HAND.n[0] * e * HAND.gripN, HAND.f[1] * HAND.gripF + HAND.n[1] * HAND.gripN, 0).applyQuaternion(b.quaternion).add(b.position);
};
const pose = (write) => { write(man.pose); assert.ok(man.pose.every(Number.isFinite)); man.apply(0); };

test('every piece of clothing is a closed skin, its faces outward, each point with its bones', () => {
  const names = new Set(Object.values(OUTFITS).flat().map(([name]) => name));
  for (const name of names) for (const coarse of [1.7, 2.6]) {
    const s = shapeOf(name, coarse), n = s.pos.length / 3;
    assert.ok(n > 40 && s.idx.length / 3 < 9000, `${name}: ${n} points, ${s.idx.length / 3} triangles`);
    assert.ok(s.pos.every(Number.isFinite) && s.nor.every(Number.isFinite), name);
    let volume = 0;
    for (let i = 0; i < s.idx.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const v = s.idx[i + k] * 3; return [s.pos[v], s.pos[v + 1], s.pos[v + 2]]; });
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    if (!['belt', 'chin', 'bagStraps'].includes(name)) assert.ok(volume > 0, `${name} is inside out`);
    for (let i = 0; i < n; i++) {
      const w = s.skinWeight.slice(i * 4, i * 4 + 4), sum = w.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1) < 1e-3, `${name}: a point's shares add up to ${sum}`);
      for (let k = 0; k < 4; k++) assert.ok(s.skinIndex[i * 4 + k] < BONES.length);
    }
  }
});

test('the shapes are made a little at a time', () => {
  const job = pieceJob('jacket', 1.7);
  let parts = 0;
  while (!job.next().done) parts++;
  assert.ok(parts > 30, `${parts} parts`);
  assert.equal(workOnPeople(1e4), true);
});

test('climbing: his hands on the ropes, his boots on the steps, his knees clear of them, and no jump from one moment to the next', () => {
  let was = null;
  for (let y = 0.5; y <= LADDER.top + 1e-9; y += 0.01) {
    pose((P) => ladderPose(P, LADDER, y));
    const n = Math.floor(y / LADDER.step + 1e-6), f = y / LADDER.step - n, m = n % 2;
    // One hand and the other foot hold while the others go up.
    const hold = grip(m), target = [12, 13, 14].map((k) => man.pose[k + m * 7]);
    assert.ok(hold.distanceTo(new THREE.Vector3(...target)) < 0.03, `hand off its hold by ${hold.distanceTo(new THREE.Vector3(...target)).toFixed(3)} at ${y.toFixed(2)}`);
    const planted = place(`foot${m ? 'L' : 'R'}`), k = 32 + (1 - m) * 5;
    assert.ok(planted.distanceTo(new THREE.Vector3(man.pose[k], man.pose[k + 1], man.pose[k + 2])) < 0.01, `boot off its step at ${y.toFixed(2)}`);
    if (n * LADDER.step < LADDER.top - 0.1) assert.ok(Math.abs(planted.y - 0.095 - 0.015 - (n * LADDER.step - y)) < 1e-6);
    // The knee's half thickness is about 7 cm, a step's half depth 6.
    if (y < LADDER.top - 0.7) for (const s of ['L', 'R']) assert.ok(place(`shin${s}`).z < LADDER.z - 0.13, `a knee in the ladder at ${y.toFixed(2)} (${(LADDER.z - place(`shin${s}`).z).toFixed(3)})`);
    const now = man.bones.map((b) => b.position.clone().setY(b.position.y + y));
    if (was) now.forEach((p, i) => assert.ok(p.distanceTo(was[i]) < 0.1, `${BONES[i]} jumps ${p.distanceTo(was[i]).toFixed(3)} at ${y.toFixed(2)}`));
    was = now;
    void f;
  }
});

test('over her side: on from the ladder\'s head without a jump, and standing on the deck at the end', () => {
  const ahead = LADDER.z + LADDER.out + 0.88, at = () => man.bones.map((b) => b.position.clone());
  pose((P) => ladderPose(P, LADDER, LADDER.top));
  let was = at();
  for (let k = 0; k <= 1.0001; k += 0.005) {
    pose((P) => boardPose(P, LADDER, Math.min(1, k), ahead));
    const now = at();
    now.forEach((p, i) => assert.ok(p.distanceTo(was[i]) < 0.075, `${BONES[i]} jumps ${p.distanceTo(was[i]).toFixed(3)} at ${k.toFixed(3)}`));
    for (const s of ['L', 'R']) assert.ok(place(`foot${s}`).z < LADDER.z + LADDER.out || place(`foot${s}`).y > JOINTS.ankle[1] - 0.03, 'a boot through the deck');
    was = now;
  }
  pose((P) => standPose(P, 0));
  at().forEach((p, i) => assert.ok(p.setZ(p.z + ahead).distanceTo(was[i]) < 0.02, BONES[i]));
});

test('walking: a planted boot stays where it is on the deck, and every other pace is alike', () => {
  const feet = [];
  for (let s = 0; s < 4 * PACE_M; s += 0.01) {
    pose((P) => walkPose(P, s));
    feet.push(['L', 'R'].map((e) => { const p = place(`foot${e}`); return [p.z + s, p.y]; }));
  }
  let planted = 0;
  for (let i = 1; i < feet.length; i++) for (const e of [0, 1]) if (feet[i][e][1] < 0.0955 && feet[i - 1][e][1] < 0.0955) { planted++; assert.ok(Math.abs(feet[i][e][0] - feet[i - 1][e][0]) < 0.004, `slides ${feet[i][e][0] - feet[i - 1][e][0]}`); }
  assert.ok(planted > 60, `${planted}`);
  const a = walkPose(newPose(), 0.4), b = walkPose(newPose(), 0.4 + 2 * PACE_M);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9));
});

test('two shaking hands meet; every other pose is a possible one', () => {
  pose((P) => shakePose(P, 0, 0.96, 1));
  const his = grip(1);
  assert.ok(Math.abs(his.z - 0.48) < 0.03 && Math.abs(his.x) < 0.05, JSON.stringify(his));
  for (const write of [helmPose, kneelPose, sitPose, liePose, (P, t) => floatPose(P, t, 1), standPose]) for (const t of [0, 1.3, 7]) {
    pose((P) => write(P, t));
    assert.equal(man.pose.length, POSE_SIZE);
    for (const b of man.bones) assert.ok(Number.isFinite(b.position.length()) && Math.abs(b.quaternion.length() - 1) < 1e-6);
  }
});

test('one draw call each, a geometry shared by all in the same clothes, all of it given back', () => {
  const two = people.figure('pilot');
  two.apply(0);
  const mesh = (f) => f.group.children.find((o) => o.isSkinnedMesh);
  assert.equal(man.group.children.length, 1);
  assert.equal(mesh(man).geometry, mesh(two).geometry);
  // Far off he is plainer.
  workOnPeople(1e4);
  man.apply(0);
  two.apply(200);
  assert.ok(mesh(two).geometry.index.count < mesh(man).geometry.index.count * 0.6);
  let freed = 0;
  mesh(man).geometry.addEventListener('dispose', () => freed++);
  people.dispose();
  assert.equal(freed, 1);
});
