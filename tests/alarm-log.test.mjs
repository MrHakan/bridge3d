// The alarm log: the alert manager's journal (js/bam.js) and what the monitor and the full list show of it (js/alarm-log.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { BAM_TIMING, createAlertManager } from '../js/bam.js';
import { LOG_ROWS, STATE_TEXT, alarmSystem, clip, isOn, isWaiting, logCounts, machineryTiles, utcClock } from '../js/alarm-log.js';

const alarm = { id: 'blackout', level: 'alarm', text: 'Blackout' }, warning = { id: 'gnss-lost', level: 'warning', text: 'GNSS lost' }, caution = { id: 'squat', level: 'caution', text: 'Squat 1.2 m' };

test('the journal has one entry an alert, newest first, with when it came, was acknowledged and cleared in the run\'s time', () => {
  const bam = createAlertManager();
  // The run's time goes ten times the alert clock's under time warp: the journal has the run's.
  bam.update([warning], 1, 10);
  bam.update([warning, alarm], 2, 20);
  assert.deepEqual(bam.journal.map((e) => [e.no, e.id, e.state, e.raised, e.acked, e.cleared]), [[2, 'blackout', 'unack', 20, null, null], [1, 'gnss-lost', 'unack', 10, null, null]]);
  // Acknowledged, then cleared: done with.
  bam.acknowledge('gnss-lost', 3, 30);
  bam.update([alarm], 4, 40);
  assert.deepEqual([bam.journal[1].state, bam.journal[1].acked, bam.journal[1].cleared], ['cleared', 30, 40]);
  // Cleared first: it waits for its acknowledgement.
  bam.update([], 5, 50);
  assert.deepEqual([bam.journal[0].state, bam.journal[0].cleared, isOn(bam.journal[0]), isWaiting(bam.journal[0])], ['rectified', 50, false, true]);
  // Back before that: the same entry, on again.
  bam.update([alarm], 6, 60);
  assert.deepEqual([bam.journal.length, bam.journal[0].state, bam.journal[0].cleared], [2, 'unack', null]);
  bam.update([], 7, 70);
  bam.acknowledge(null, 8, 80);
  assert.deepEqual([bam.journal[0].state, bam.journal[0].acked, bam.journal[0].cleared], ['cleared', 80, 70]);
  // Raised once more after that: a new entry.
  bam.update([alarm], 9, 90);
  assert.deepEqual([bam.journal.length, bam.journal[0].no, bam.journal[0].raised], [3, 3, 90]);
});

test('an entry keeps the highest level its alert reached; a caution asks for no acknowledgement', () => {
  const bam = createAlertManager(), at = (level, t) => bam.update([{ id: 'ukc', level, text: `UKC ${level}` }], t);
  at('caution', 1);
  assert.deepEqual([bam.journal[0].state, isWaiting(bam.journal[0])], ['active', false]);
  at('warning', 2);
  bam.acknowledge(null, 3);
  at('alarm', 4);
  assert.deepEqual([bam.journal[0].level, bam.journal[0].state, bam.journal[0].acked, bam.journal[0].text], ['alarm', 'unack', null, 'UKC alarm']);
  at('caution', 5);
  assert.deepEqual([bam.journal.length, bam.journal[0].level, bam.journal[0].state], [1, 'alarm', 'active']);
});

test('the journal goes past the last events of the history, up to its own size; its revision moves only with it', () => {
  const bam = createAlertManager({ timing: { ...BAM_TIMING, journalSize: 30 } });
  for (let i = 0; i < 40; i++) bam.update([{ ...caution, id: `new-${i}` }], i);
  assert.equal(bam.history.length, BAM_TIMING.historySize);
  assert.deepEqual([bam.journal.length, bam.journal[0].no, bam.journal.at(-1).no], [30, 40, 11]);
  const rev = bam.rev;
  bam.update([{ ...caution, id: 'new-39' }], 41);
  assert.equal(bam.rev, rev);
  bam.reset();
  assert.ok(bam.journal.length === 0 && bam.rev !== rev);
  bam.update([caution], 1);
  assert.equal(bam.journal[0].no, 1);
});

test('systems, counts, the time of day and a text cut to its column', () => {
  assert.equal(LOG_ROWS, 16);
  for (const [id, name] of [['blackout', 'POWER'], ['steering-jam', 'STEERING'], ['gnss-lost', 'POSITION'], ['cpa-tt3', 'TARGETS'], ['ukc', 'HULL'], ['xtd', 'ECDIS'], ['mob', 'SAFETY']]) assert.equal(alarmSystem(id), name, id);
  const bam = createAlertManager();
  bam.update([alarm, warning, caution], 1);
  bam.acknowledge('gnss-lost', 2);
  assert.deepEqual(logCounts(bam.journal), { on: 3, waiting: 1, all: 3 });
  assert.ok(bam.journal.every((e) => STATE_TEXT[e.state]));
  assert.equal(utcClock(9.5 * 3600, 61), '09:31:01');
  assert.equal(utcClock(23 * 3600, 3600.9), '00:00:00');
  assert.equal(clip('GNSS lost', 9), 'GNSS lost');
  assert.equal(clip('Steering gear failure: the rudder', 24), 'Steering gear failure…');
});

test('the machinery over the list: what has failed is marked, nothing without a feed', () => {
  const at = (machinery, f = {}) => Object.fromEntries(machineryTiles({ engine: 0.5, steerMode: 'auto', ...f, machinery: { order: 'Half ahead', power: 'main', steering: null, gnss: 'ok', dr: false, ...machinery } }).map(([k, v, tone]) => [k, `${v} ${tone}`]));
  assert.deepEqual(at({}), { 'MAIN ENGINE': 'AHEAD ok', ORDER: 'HALF AHEAD idle', OUTPUT: '50 % idle', POWER: 'MAIN ok', STEERING: 'AUTO ok', POSITION: 'GNSS ok' });
  const bad = at({ power: 'dead', steering: 'jam', gnss: 'lost', dr: true }, { engine: 0 });
  assert.deepEqual([bad['MAIN ENGINE'], bad.POWER, bad.STEERING, bad.POSITION], ['NOT READY bad', 'BLACKOUT bad', 'JAMMED bad', 'GNSS LOST bad']);
  assert.deepEqual(machineryTiles(null), []);
});
