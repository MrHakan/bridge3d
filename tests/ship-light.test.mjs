// What the ships are made of and their lights by night (js/ship-light.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.min.js';
import { createShipLight, hullTop, SHIP_NIGHT } from '../js/ship-light.js';

const manifest = JSON.parse(readFileSync(new URL('../models/manifest.json', import.meta.url), 'utf8'));
const ships = manifest.filter((e) => e.group === 'ships');
/** A material's shaders as three has them when it compiles it. */
const compiled = (m) => {
  const lib = THREE.ShaderLib[m.isMeshLambertMaterial ? 'lambert' : 'standard'];
  const s = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  m.onBeforeCompile(s, null);
  return s;
};

test('every ship model has a main deck under its top, and a passenger ship is the best lit', () => {
  for (const e of ships) { const y = hullTop(e); assert.ok(y > 0.8 && y < e.heightM * 0.8, `${e.key}: ${y}`); }
  assert.ok(SHIP_NIGHT.cruise.lit > SHIP_NIGHT.ferry.lit * 0.9 && SHIP_NIGHT.ferry.lit > SHIP_NIGHT.other.lit && SHIP_NIGHT.cruise.wash > 5 * SHIP_NIGHT.other.wash);
});

test('the patch finds its places in both of three\'s lit materials, keeps the hook that was there, and patches once', () => {
  const light = createShipLight(THREE, {}), entry = ships.find((e) => e.key === 'ferry');
  for (const Kind of [THREE.MeshStandardMaterial, THREE.MeshLambertMaterial]) {
    for (const part of ['hull', 'deck', 'house', 'balcony', 'glass', 'box', 'plain', 'yard']) {
      const m = new Kind();
      let kept = 0;
      m.onBeforeCompile = () => { kept++; };
      assert.equal(light.patch(light.patch(m, part, entry), 'plain'), m);
      const s = compiled(m);
      assert.equal(kept, 1);
      assert.match(s.vertexShader, /vShp = transformed;/);
      // A ship built on the page says what each face is.
      for (const mark of ['vYard = aYard;', 'vYSeed = aYard.z;', 'gl_Position.z -= 5e-7']) assert.equal(s.vertexShader.includes(mark), part === 'yard', `${part}: ${mark}`);
      for (const mark of ['int yKind = int(vYard.x + 0.5);', 'shpGloss = yGloss', '#define SHIP_YARD']) assert.equal(s.fragmentShader.includes(mark), part === 'yard', `${part}: ${mark}`);
      for (const mark of ['shpGloss = uShipOwn.w', 'totalEmissiveRadiance += diffuseColor.rgb * mix(uShipHorizon', 'win *= 1.0 - smoothstep(0.35, 0.7, vShpN.z)', 'reflect(I, shpN)']) assert.equal(s.fragmentShader.split(mark).length, 2, `${part}: ${mark}`);
      assert.equal(s.fragmentShader.includes('mix(roughnessFactor, 0.2, shpWet)'), Kind === THREE.MeshStandardMaterial);
      assert.ok(s.uniforms.uShipDay && s.uniforms.uShipOwn.value.w > 0);
      assert.match(m.customProgramCacheKey(), new RegExp(`:${part}:`));
    }
  }
});

test('the light is one for all the ships: a new day, once set, is on every material; Lite leaves the steel out', () => {
  const horizon = new THREE.Color(0.1, 0.2, 0.3), light = createShipLight(THREE, { horizon }), lite = createShipLight(THREE, { lite: true });
  const a = compiled(light.patch(new THREE.MeshStandardMaterial(), 'hull', ships[0])), b = compiled(light.patch(new THREE.MeshStandardMaterial(), 'glass', ships[1]));
  light.update(0.25, 7000);
  assert.equal(a.uniforms.uShipDay.value, 0.25);
  assert.equal(a.uniforms.uShipDay, b.uniforms.uShipDay);
  assert.equal(a.uniforms.uShipHorizon.value, horizon, 'the sky\'s own colour, not a copy');
  assert.ok(a.uniforms.uShipTime.value < 6284);
  assert.ok(a.fragmentShader.startsWith('#define SHIP_FULL') && !compiled(lite.patch(new THREE.MeshStandardMaterial(), 'hull', ships[0])).fragmentShader.includes('#define SHIP_FULL'));
});

test('a house built on the hull has the windows, and the hull\'s own paint then none; a bridge under way is dark', () => {
  const light = createShipLight(THREE, {}), by = (key) => ships.find((e) => e.key === key);
  const own = (part, key) => compiled(light.patch(new THREE.MeshStandardMaterial(), part, by(key))).uniforms;
  for (const key of ['container', 'tanker', 'cruise']) {
    assert.equal(own('hull', key).uShipOwn.value.y, 0, key);
    assert.ok(own('house', key).uShipOwn.value.y > 0.3, key);
  }
  assert.ok(own('hull', 'ferry').uShipOwn.value.y > 0.5);
  // The windows' fore end and top, in the model's own metres: a tug's wheelhouse is over them, a pilot boat has none lit.
  const tug = own('hull', 'tug').uShipHouse.value, pilot = own('hull', 'pilot').uShipHouse.value;
  assert.ok(tug.y > hullTop(by('tug')) + 1.5 && tug.y < 0.4 * by('tug').heightM, `${tug.y}`);
  assert.deepEqual([pilot.x, pilot.y], [0, 0]);
  assert.ok(own('hull', 'coaster').uShipHouse.value.x < -0.2 * by('coaster').lengthM, 'the house aft, not the hatches');
});
