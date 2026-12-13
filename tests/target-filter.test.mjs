// Target filter: sleeping AIS targets filtered by range, class, net buoys and speed; never the ones on watch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTargetFilter, filterSettings, storedSettings, FILTER_GUIDE } from '../js/target-filter.js';

const NM = 1852;
const ais = (id, rangeNm, o = {}) => ({ kind: 'ais', id, state: 'sleeping', range: rangeNm * NM, sog: 6, static: { cls: 'A' }, ...o });

test('target filter: off as it starts; on, it hides sleeping targets by range, Class B, net buoys and speed, and counts them', () => {
  const list = [
    ais('far', 9), ais('near', 2), ais('b', 4, { static: { cls: 'B' } }), ais('buoy', 4, { static: { cls: 'B' }, netBuoy: true, sog: 0 }),
    ais('slow', 4, { sog: 0.4 }), ais('beyond', 20)
  ];
  const f = createTargetFilter();
  assert.equal(f.settings.on, false);
  assert.equal(f.apply(list).shown.length, 6, 'IMO ALL as it starts');
  f.set({ on: true });
  let v = f.apply(list);
  assert.deepEqual(v.shown.map((t) => t.id), ['near', 'b', 'buoy', 'slow'], 'beyond 6 NM hidden');
  assert.equal(v.hidden, 2);
  f.set({ rangeNm: Infinity, classB: true });
  v = f.apply(list);
  assert.deepEqual(v.shown.map((t) => t.id), ['far', 'near', 'slow', 'beyond'], 'Class B (the buoy too) hidden');
  f.set({ classB: false, netBuoys: true });
  v = f.apply(list);
  assert.deepEqual(v.shown.map((t) => t.id), ['far', 'near', 'b', 'slow', 'beyond'], 'the net buoy hidden');
  f.set({ slow: true });
  v = f.apply(list);
  assert.deepEqual(v.shown.map((t) => t.id), ['far', 'near', 'b', 'beyond'], 'the net buoy and the slow one hidden');
  assert.equal(v.hidden, 2);
  f.set({ netBuoys: false, slow: false, compact: true });
  v = f.apply(list);
  assert.deepEqual(v.shown.filter((t) => t.compact).map((t) => t.id), ['far', 'b', 'buoy', 'slow', 'beyond'], 'beyond 2 NM drawn compact');
  f.set({ on: false });
  assert.ok(f.apply(list).shown.every((t) => !t.compact), 'off: none compact');
});

test('target filter: never hides a dangerous, activated, lost, tracked, trainee\'s or selected target, or a radar track', () => {
  const f = createTargetFilter({ on: true, rangeNm: 3, classB: true, netBuoys: true, slow: true });
  const keep = [
    ais('danger', 9, { dangerous: true }), ais('act', 9, { state: 'activated', activated: true }), ais('lost', 9, { state: 'lost', activated: false }),
    ais('fused', 9, { tt: 4 }), ais('trainee', 9, { player: true, static: { cls: 'B' } }), ais('sel', 9, { netBuoy: true }),
    ais('selTrack', 9, { ttId: 'tt7' }), { kind: 'tt', id: 'tt2', state: 'tracking', range: 11 * NM, sog: 0 }
  ];
  const v = f.apply([...keep, ais('gone', 9)], 'sel');
  assert.deepEqual(v.shown.map((t) => t.id), keep.map((t) => t.id).filter((id) => id !== 'selTrack'));
  assert.equal(v.hidden, 2);
  assert.ok(f.apply(keep, 'tt7').shown.some((t) => t.id === 'selTrack'), 'the selected track\'s AIS target');
});

test('target filter: settings kept as JSON and read back; bad values fall back', () => {
  const f = createTargetFilter({ on: true, rangeNm: Infinity, netBuoys: true });
  const back = filterSettings(JSON.parse(JSON.stringify(storedSettings(f.settings))));
  assert.deepEqual(back, f.settings);
  assert.equal(back.rangeNm, Infinity);
  assert.deepEqual(filterSettings({ on: 'yes', rangeNm: 5, classB: 1 }), { ...FILTER_GUIDE.defaults });
  assert.deepEqual(filterSettings(null), { ...FILTER_GUIDE.defaults });
});
