import test from 'node:test';
import assert from 'node:assert/strict';

// A browser's storage and a fake audio context: a gain records where it is set.
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
const fakeContext = () => {
  const made = [];
  const ctx = {
    currentTime: 3, destination: { name: 'speakers' }, made,
    createGain() {
      const g = { to: null, gain: { value: 1, setTargetAtTime(v) { this.value = v; } }, connect(n) { g.to = n; return n; } };
      made.push(g);
      return g;
    },
  };
  return ctx;
};

test('sound: one gain per context into its speakers, at 0 while off, and kept in this browser', async () => {
  let spoke = 0;
  globalThis.speechSynthesis = { cancel: () => { spoke++; } };
  const { soundOn, output, setSound } = await import('../js/sound-out.js');
  assert.equal(soundOn(), true, 'on by default');
  const a = fakeContext(), b = fakeContext();
  const ga = output(a);
  assert.equal(output(a), ga, 'made once per context');
  assert.equal(ga.to, a.destination);
  assert.equal(ga.gain.value, 1);
  setSound(false);
  assert.equal(soundOn(), false);
  assert.equal(ga.gain.value, 0, 'a context made before goes quiet');
  assert.equal(output(b).gain.value, 0, 'and one made after starts quiet');
  assert.equal(kept.get('bridge3d.sound'), 'off');
  assert.equal(spoke, 1, 'speech in progress is stopped');
  setSound(true, false);
  assert.equal(ga.gain.value, 1);
  assert.equal(output(b).gain.value, 1);
  assert.equal(kept.get('bridge3d.sound'), 'off', 'not kept when asked not to');
  assert.equal(a.made.length + b.made.length, 2, 'no new node on each sound');
});
