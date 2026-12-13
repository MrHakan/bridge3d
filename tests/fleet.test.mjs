import test from 'node:test';
import assert from 'node:assert/strict';
import { OWN_SHIPS as COLREG_SHIPS, SHIP_TYPES, makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
import { OWN_SHIPS, OWN_SHIP_GROUPS, WORKING_DRAUGHT } from '../js/fleet.js';
import { loadingCondition, LOADINGS } from '../js/keel.js';
import { NEAR_DECKS } from '../js/ownship3d.js';

test('the own-ship list: every self-propelled traffic type, colreg3d\'s four unchanged, each in a group', () => {
  for (const id of Object.keys(COLREG_SHIPS)) {
    assert.equal(OWN_SHIPS[id].L, COLREG_SHIPS[id].L, id);
    assert.equal(OWN_SHIPS[id].label, COLREG_SHIPS[id].label, id);
  }
  const groups = new Set(OWN_SHIP_GROUPS.map(([g]) => g));
  for (const [id, s] of Object.entries(OWN_SHIPS)) {
    assert.equal(s.type, id);
    assert.ok(SHIP_TYPES[id], `${id} is a traffic type`);
    assert.ok(groups.has(s.group), `${id} in a group`);
    const [lo, hi] = SHIP_TYPES[id].L;
    assert.ok(s.L >= lo && s.L <= hi, `${id}: ${s.L} m within the type's ${lo}-${hi} m`);
    assert.match(s.label, new RegExp(` · ${s.L} m$`));
  }
  for (const id of ['bulk', 'lng', 'cruise', 'trawler', 'pilot', 'motorboat']) assert.ok(OWN_SHIPS[id], id);
  for (const id of NEAR_DECKS) assert.ok(OWN_SHIPS[id], `${id} has a near deck and is in the list`);
});

test('every own ship floats upright in every loading; working craft keep their draught', () => {
  for (const id of Object.keys(OWN_SHIPS)) {
    const spec = makeShipSpec(id, mulberry32(1), { L: OWN_SHIPS[id].L });
    for (const loading of Object.keys(LOADINGS)) {
      const c = loadingCondition(spec, loading);
      assert.ok(c.mean > 0 && c.mean <= spec.T + 1e-9, `${id} ${loading} draught ${c.mean}`);
      assert.ok(c.gmFluid > 0.3, `${id} ${loading} GM ${c.gmFluid}`);
      if (WORKING_DRAUGHT.has(id)) assert.ok(c.mean >= 0.9 * spec.T - 1e-9, `${id} ${loading} keeps her draught`);
    }
  }
});
