// A trainee's tug on another ship's line (#120 step 7: js/net/towline.js over js/net/session.js): her
// master passes the line when she lies off the ship's bow at her speed, the host has its pull, both ships
// feel it, and either master lets it go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { encodeLine, decodeLine, encodeTow, decodeTow, encodeCmd, decodeCmd, HOST_TYPES, GUEST_TYPES, MSG } from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { fairleads, hookX, pointOn, TOWLINE_GUIDE } from '../js/net/towline.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'calm', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

test('tow wire: the master\'s word and the host\'s pull and lines', () => {
  assert.ok(GUEST_TYPES.has(MSG.line) && HOST_TYPES.has(MSG.tow));
  assert.deepEqual(decodeLine(wire(encodeLine({ op: 'fast' }))), { op: 'fast' });
  assert.deepEqual(decodeLine(wire(encodeLine({ op: 'go' }))), { op: 'go' });
  for (const bad of [null, {}, { op: 2 }, { op: -1 }, { op: 'fast' }]) assert.equal(decodeLine(bad), null, JSON.stringify(bad));
  const t = decodeTow(wire(encodeTow({ X: 1234.4, Y: -50.6, N: 98765, lines: [{ end: 'tug', with: 'Delta', at: 'stern', t: 31.26 }] })));
  assert.deepEqual(t, { X: 1234, Y: -51, N: 98800, lines: [{ end: 'tug', with: 'Delta', at: 'stern', t: 31.3 }] });
  for (const bad of [null, { f: [1, 2], ls: [] }, { f: [1, 2, 3], ls: [[2, 'x', 0, 1]] }, { f: [1, 2, 1e9], ls: [] }, { f: [1, 2, 3], ls: [[0, 'x', 0, -1]] }])
    assert.equal(decodeTow(bad), null, JSON.stringify(bad));
  assert.deepEqual(decodeCmd(wire(encodeCmd({ kind: 'line', text: 'Your line is fast.' }))), { kind: 'line', with: 0, text: 'Your line is fast.' });
});

test('tow: a line\'s pull on her hull moves her (sim.js setTow), and goes with null', () => {
  const run = (f) => {
    const s = createSession(istanbul, { seed: 5, ...OPTS });
    s.setTow(f, f ? [{ end: 'ship', with: 'Kuvvet', at: 'bow', t: 50 }] : []);
    const e0 = s.own.e, n0 = s.own.n;
    for (let i = 0; i < 90 / STEP; i++) s.step();
    return { run: Math.hypot(s.own.e - e0, s.own.n - n0), speed: s.own.speed, tow: s.tow };
  };
  const free = run(null), pulled = run({ X: 50 * 1000 * 9.80665, Y: 0, N: 0 });
  assert.ok(pulled.run - free.run > 10, `fifty tonnes ahead for a minute and a half: ${(pulled.run - free.run).toFixed(1)} m more`);
  assert.ok(pulled.speed > free.speed);
  assert.equal(pulled.tow[0].with, 'Kuvvet');
  const s = createSession(istanbul, { seed: 5, ...OPTS });
  s.setTow({ X: NaN, Y: 0, N: 0 });
  assert.deepEqual(s.tow, []);
});

/** The instructor's container ship and a trainee's tug over the in-memory netplay. */
function exercise() {
  const hub = createHub({ kind: 'peer' });
  let ms = 0;
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed: 31, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => ms });
  const hostWords = [];
  host.on('note', (t) => hostWords.push(t));
  const st = createNetStation(hub.guest('tug'), { ship: 'tug', loading: 'loaded', name: 'Tug master' }, { now: () => ms });
  const tug = { st, start: null, session: null, words: [] };
  st.on('start', (v) => { tug.start = v; });
  st.on('note', (t) => tug.words.push(t));
  st.tick(0.1, ms);
  hub.flush();
  const net = host.prepare();
  const hs = createSession(istanbul, { seed: 31, ...OPTS, net });
  host.begin(hs);
  hub.flush();
  const attach = () => {
    if (tug.session || !tug.start) return;
    tug.session = createSession(istanbul, { seed: tug.start.setup.seed, ...tug.start.setup.opts, net: tug.start.net });
    st.attach(tug.session);
  };
  attach();
  const run = (seconds, each = null, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) {
      ms += dt * 1000;
      hs.advance(dt);
      if (tug.session) tug.session.advance(dt);
      each?.();
      host.tick(dt);
      st.tick(dt, ms);
      attach();
      hub.flush();
    }
  };
  return { hub, host, hs, tug, hostWords, run };
}

/**
 * The tug held `gap` metres from the ship's bow fairlead, ahead of her, at her heading and speed: on her
 * station and in the host's world alike (as if she had steamed there; the host's referee takes no jumps).
 */
function holdAhead(x, gap) {
  return () => {
    const own = x.hs.own, t = x.tug.session.own, ahead = fairleads(own.spec)[0].x + gap - hookX(t.spec);
    const [e, n] = pointOn(own, ahead), pose = { e, n, heading: own.heading, speed: own.speed, drift: [...(own.drift ?? [0, 0])], rot: 0 };
    Object.assign(t, pose);
    const w = x.host.world.shipOf(x.tug.st.seat?.seat ?? 1);
    if (w) { Object.assign(w, pose, { drift: [...pose.drift] }); if (w.net?.fix) Object.assign(w.net.fix, { e, n }); }
  };
}

test('net tow: a trainee\'s tug passes her line to the instructor\'s ship; the host has its pull on both; she lets go', () => {
  const x = exercise();
  x.run(2);
  assert.ok(x.tug.session, 'the tug\'s station is in the exercise');
  assert.equal(x.tug.session.own.spec.type, 'tug');
  // The instructor's container ship has no line to pass.
  x.run(1.2);
  assert.equal(x.host.line('fast'), false);
  assert.match(x.hostWords.at(-1), /Only a tug passes her line/);
  // Too far off: nothing.
  const far = holdAhead(x, TOWLINE_GUIDE.reachM + 40);
  x.run(1.5, far);
  assert.equal(x.tug.st.line('fast'), true);
  x.run(0.5, far);
  assert.match(x.tug.words.at(-1), /No ship's fairlead within 80 m of your towing hook/);
  // Off her bow at her speed, the hulls clear: fast.
  const near = holdAhead(x, 45);
  x.run(1.5, near);
  x.tug.st.line('fast');
  x.run(0.5, near);
  const name = x.hs.own.spec.name;
  assert.equal(x.tug.words.at(-1), `Your line is fast on ${name}'s bow.`);
  assert.equal(x.hostWords.at(-1), `${x.tug.session.own.spec.name}'s line is fast on your bow.`);
  assert.ok(x.hs.record.events.some((e) => e.id === 'tow' && /line is fast on your bow/.test(e.text)), 'in the instructor\'s record');
  assert.ok(x.tug.session.record.events.some((e) => e.id === 'tow' && /Your line is fast/.test(e.text)), 'in the tug\'s record');
  // Slack: lines on both, no pull.
  x.run(1, near);
  assert.deepEqual(x.hs.tow.map((l) => [l.end, l.at]), [['ship', 'bow']]);
  assert.deepEqual(x.tug.session.tow.map((l) => [l.end, l.with, l.at]), [['tug', name, 'bow']]);
  assert.ok(x.hs.tow[0].t < 1e-9);
  // Taut: the tug steams on three metres past the slack; the ship is pulled ahead, the tug held back.
  const taut = holdAhead(x, 45 + TOWLINE_GUIDE.slackM + 3);
  x.run(1.5, taut);
  assert.ok(Math.abs(x.hs.tow[0].t - 30) < 3, `about half her bollard pull: ${x.hs.tow[0].t}`);
  assert.ok(Math.abs(x.tug.session.tow[0].t - 30) < 3, `the tug hears it: ${x.tug.session.tow[0].t}`);
  assert.equal(x.host.towLines[0].end, 'ship');
  // Her master lets go: no lines on either, no pull.
  x.tug.st.line('go');
  x.run(1, taut);
  assert.equal(x.tug.words.at(-1), `Your line on ${name} is let go.`);
  assert.match(x.hostWords.at(-1), /line on your bow is let go\.$/);
  assert.deepEqual(x.hs.tow, []);
  assert.deepEqual(x.tug.session.tow, []);
  x.tug.st.line('go');
  x.run(0.5, taut);
  assert.equal(x.tug.words.at(-1), 'No line is fast.');
});

test('net tow: snatched past its breaking load it parts; the instructor lets go of a tug\'s line on her', () => {
  const x = exercise();
  x.run(2);
  const near = holdAhead(x, 45);
  x.run(1.5, near);
  x.tug.st.line('fast');
  x.run(1, near);
  assert.equal(x.hs.tow.length, 1);
  // The instructor's master lets it go from his end.
  assert.equal(x.host.line('go'), true);
  x.run(1, near);
  assert.deepEqual(x.hs.tow, []);
  assert.deepEqual(x.tug.session.tow, []);
  assert.match(x.tug.words.at(-1), /^Your line on .+ is let go\.$/);
  // Fast again, then a snatch: 20 m past the slack at once.
  x.tug.st.line('fast');
  x.run(1, near);
  assert.equal(x.hs.tow.length, 1);
  x.run(0.5, holdAhead(x, 45 + TOWLINE_GUIDE.slackM + 20));
  assert.match(x.tug.words.at(-1), /^Your line to .+ parted at \d+ t\.$/);
  assert.match(x.hostWords.at(-1), /line on your bow parted at \d+ t\.$/);
  assert.deepEqual(x.hs.tow, []);
});
