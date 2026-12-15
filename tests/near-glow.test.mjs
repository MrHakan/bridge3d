import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { nearGlow, nearGlowShader, NEAR_GLOW } from '../js/near-glow.js';

// The NDC depth the patched shader gives a vertex `d` metres away (the GLSL's sum, in JS).
function patchedDepth(camera, d) {
  const e = camera.projectionMatrix.elements;
  const k = Math.min(NEAR_GLOW.reach, Math.max(d * NEAR_GLOW.share, Math.min(d, 2)));
  return (e[14] - e[10] * k) / k;
}
const ndcAt = (camera, d) => new THREE.Vector3(0, 0, -d).applyMatrix4(camera.projectionMatrix).z;

test('a light glow is depth-tested at a point near the eye: the wheelhouse hides it, the sea and its own hull do not', () => {
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 1, 30000);
  camera.updateProjectionMatrix();
  // A lamp 3 km off: its glow's depth is that of a point 400 m off, in front of the water and of her hull there,
  // behind a mullion 2 m off and her own crane 150 m off.
  const far = patchedDepth(camera, 3000);
  assert.ok(Math.abs(far - ndcAt(camera, NEAR_GLOW.reach)) < 1e-9);
  assert.ok(far < ndcAt(camera, 2999) && far > ndcAt(camera, 150) && far > ndcAt(camera, 2));
  // A lamp 100 m off: at half its distance.
  assert.ok(Math.abs(patchedDepth(camera, 100) - ndcAt(camera, 50)) < 1e-9);
  // Within the near plane's reach it keeps its own depth, never clipped in front of the near plane.
  assert.ok(patchedDepth(camera, 1.5) >= -1);
});

test('nearGlow patches built-in and custom glow materials once, and keeps them additive without depth writes', () => {
  const sprite = nearGlow(new THREE.SpriteMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  assert.equal(sprite.depthTest, true);
  assert.equal(sprite.depthWrite, false);
  assert.equal(nearGlow(sprite), sprite);
  const shader = { vertexShader: THREE.ShaderLib.sprite.vertexShader, fragmentShader: THREE.ShaderLib.sprite.fragmentShader, uniforms: {} };
  sprite.onBeforeCompile(shader, null);
  assert.equal(shader.vertexShader.match(/nearGlowK/g).length, 3, 'patched once');
  assert.ok(shader.vertexShader.indexOf('nearGlowK') > shader.vertexShader.indexOf('gl_Position = projectionMatrix'), 'after the position');
  assert.ok(shader.vertexShader.trimEnd().endsWith('}'));
  assert.match(sprite.customProgramCacheKey(), /near-glow/);
  // A custom points shader (the fishing fleet's lights).
  const points = nearGlow(new THREE.ShaderMaterial({ vertexShader: 'void main() {\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n  gl_PointSize = 4.0;\n}', depthTest: false }));
  const s2 = { vertexShader: points.vertexShader };
  points.onBeforeCompile(s2, null);
  assert.ok(s2.vertexShader.includes('gl_PointSize = 4.0;') && s2.vertexShader.indexOf('nearGlowK') > s2.vertexShader.indexOf('gl_PointSize'));
  assert.throws(() => nearGlowShader('void main() {}'), /no vertex position/);
  // The built-in mesh and points templates set it in an include (the dan buoys' glow is a mesh).
  for (const lib of ['basic', 'points']) {
    const m = nearGlow(lib === 'basic' ? new THREE.MeshBasicMaterial({ depthTest: false }) : new THREE.PointsMaterial({ depthTest: false }));
    const sh = { vertexShader: THREE.ShaderLib[lib].vertexShader };
    m.onBeforeCompile(sh, null);
    assert.ok(sh.vertexShader.indexOf('nearGlowK') > sh.vertexShader.indexOf('#include <project_vertex>'), lib);
  }
  // Astern of the eye, or through an orthographic camera, a vertex keeps its own depth.
  assert.match(nearGlowShader(THREE.ShaderLib.sprite.vertexShader), /projectionMatrix\[2\]\[3\] == -1\.0 && gl_Position\.w > 0\.0/);
  // Two glows with their own hooks keep apart programs.
  const hooked = (hook) => { const m = new THREE.SpriteMaterial(); m.onBeforeCompile = hook; return nearGlow(m); };
  assert.notEqual(hooked((s) => { s.vertexShader += '// a'; }).customProgramCacheKey(), hooked((s) => { s.vertexShader += '// b'; }).customProgramCacheKey());
});
