import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { createRainLayer } from '../js/weather3d.js';

// Rain far from the scene's origin, where the frame's render offset can put the camera (js/view3d.js).
const info = (dt) => ({ rain: 1, windFrom: 200, windKn: 18, heading: 90, speed: 6, dt, dayMix: 1, fogNear: 1500, fogFar: 14000 });
const draw = (rain, cam, dt = 0) => {
  rain.update(info(dt), cam, new THREE.Color(0x335577), 0.001, 1);
  const u = rain.mesh.material.uniforms;
  return [...u.uPhaseNear.value.toArray(), ...u.uPhaseMid.value.toArray()];
};

test('rain: the streaks are drawn from the camera, and their phase is wrapped in doubles', () => {
  const rain = createRainLayer(THREE, false);
  const near = draw(rain, new THREE.Vector3(1.25, 20, -3.5), 0.05);
  const far = draw(createRainLayer(THREE, false), new THREE.Vector3(-300960 + 1.25, 20, 250800 - 3.5), 0.05);
  // The same rain 300 km away as at the origin (both boxes, 30 and 88 m, divide the distances), to the float.
  far.forEach((v, i) => assert.ok(v >= 0 && v < 1 && Math.abs(v - near[i]) < 1e-9, `phase ${i}: ${v} against ${near[i]}`));
  const vs = rain.mesh.material.vertexShader;
  assert.match(vs, /viewMatrix \* vec4\(rpos, 0\.0\)/);
  assert.doesNotMatch(vs, /uCamPos \+|uCamPos -/);
});

test('rain: a reset of the render offset moves the camera a long way and the rain stays put', () => {
  const rain = createRainLayer(THREE, false);
  const cam = new THREE.Vector3(-384445.5, 22, 12345.25);
  draw(rain, cam, 0.05);
  const before = draw(rain, cam);
  // The reset of a 4.5° eastward offset at 36°N: the scene and the camera move together.
  const dx = 405736.45, dz = -1234.5;
  rain.shift(dx, dz);
  const after = draw(rain, cam.clone().add(new THREE.Vector3(dx, 0, dz)));
  after.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1e-9 || Math.abs(Math.abs(v - before[i]) - 1) < 1e-9, `phase ${i}: ${v} against ${before[i]}`));
});
