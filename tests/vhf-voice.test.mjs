// The VHF's reach (js/gmdss/vhf.js), its voice on the wire (js/net/adpcm.js, js/net/codec.js) and the
// host passing a ship's voice on (js/net/session.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, airDraught } from '../js/sim.js';
import { makeShipSpec } from '../js/colreg/sim-core.js';
import { mulberry32 } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { VHF_GUIDE, VHF_WEATHER, vhfRangeNm, vhfSignal, vhfPower, vhfAir } from '../js/gmdss/vhf.js';
import { createDsc } from '../js/gmdss/dsc.js';
import { VOICE_BLOCK, encodeBlock, decodeBlock, toBase64, fromBase64, blockBytes } from '../js/net/adpcm.js';
import { encodeTalk, decodeTalk, encodeVoice, decodeVoice, encodeSay, decodeSay, encodeVhf, decodeVhf, VOICE_B64_MAX, MSG, NET_VERSION } from '../js/net/codec.js';
import { createNetHost, createNetStation, VOICE_HOLD_MS, VOICE_BURST, VOICE_MAX_MS, VOICE_REST_MS, voiceOn } from '../js/net/session.js';
import { createVoice } from '../js/net/voice.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

const antenna = (type) => airDraught(makeShipSpec(type, mulberry32(1), { L: OWN_SHIPS[type].L }));

test('VHF reach: the higher her antennas (the bigger the ship), the further; 1 W reaches less than 25 W', () => {
  // The radio horizon: 2.22 NM a √m, the caller's and the listener's.
  assert.ok(Math.abs(vhfRangeNm(16, 9) - VHF_GUIDE.horizonNm * 7) < 1e-9);
  const types = Object.keys(OWN_SHIPS);
  const reach = Object.fromEntries(types.map((t) => [t, vhfRangeNm(antenna(t), antenna(t))]));
  // Ship to a ship like her: a container ship some 30 NM, a motor boat some 11.
  assert.ok(reach.container > 28 && reach.container < 36, `container ${reach.container}`);
  assert.ok(reach.motorboat > 9 && reach.motorboat < 13, `motorboat ${reach.motorboat}`);
  // Longer ships stand higher: the reach grows with her length, type by type.
  const byL = [...types].sort((a, b) => OWN_SHIPS[a].L - OWN_SHIPS[b].L);
  assert.ok(reach[byL.at(-1)] > reach[byL[0]] * 2.5, `${byL.at(-1)} against ${byL[0]}`);
  assert.ok(reach.lng > reach.coaster && reach.coaster > reach.tug && reach.tug > reach.pilot);
  // A big ship hears a small one further than two small ones hear each other.
  assert.ok(vhfRangeNm(antenna('container'), antenna('motorboat')) > reach.motorboat * 1.7);
  // 1 W: the fourth root of 1/25 of it, under half.
  assert.ok(Math.abs(vhfRangeNm(30, 30, 1) / vhfRangeNm(30, 30, 25) - Math.pow(1 / 25, 0.25)) < 1e-9);
  assert.equal(vhfPower(5), 1);
  assert.equal(vhfPower(25), 25);
  assert.equal(vhfPower(undefined), 25);
  assert.equal(vhfPower(null), 25);
  // Clear to 60 % of the reach, weaker to its edge, nothing beyond.
  const r = vhfRangeNm(25, 25);
  assert.equal(vhfSignal(r * 0.5, 25, 25), 1);
  const edge = vhfSignal(r * 0.9, 25, 25);
  assert.ok(edge > 0 && edge < 0.5, `${edge}`);
  assert.equal(vhfSignal(r * 1.01, 25, 25), 0);
  assert.equal(vhfSignal(NaN, 25, 25), 0);
});

test('a set\'s power and how well it hears a ship: her antennas, the caller\'s, her channel', () => {
  const at = { lat: 40.9, lon: 28.9 };
  const big = createDsc({ seed: 3, at, areaId: 'istanbul', antennaM: 52 });
  const small = createDsc({ seed: 3, at, areaId: 'istanbul', antennaM: 6 });
  assert.equal(big.power, 25);
  // A caller 25 NM north, her antennas 20 m up: the big ship hears her, the motor boat does not.
  const call = { at: [at.lat + 25 / 60, at.lon], ah: 20, pw: 25, ch: 16 };
  assert.ok(big.signal(call) > 0);
  assert.equal(small.signal(call), 0);
  // At 1 W the big ship does not hear her either.
  assert.equal(big.signal({ ...call, pw: 1 }), 0);
  // Not on her channel: nothing.
  assert.equal(big.signal({ ...call, ch: 12 }), 0);
  assert.equal(big.setPower(1), true);
  assert.equal(big.power, 1);
  assert.equal(big.setPower(1), false, 'already');
  // Her RT goes out at her power; DSC at 25 W.
  const out = [];
  big.out = (m) => out.push(m);
  big.transmit('Test call');
  assert.equal(out.at(-1).pw, 1);
});

test('VHF voice on the wire: IMA ADPCM keeps the speech, base64 the bytes', () => {
  const pcm = new Int16Array(VOICE_BLOCK);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(9000 * Math.sin((2 * Math.PI * 440 * i) / 8000) + 3000 * Math.sin((2 * Math.PI * 1250 * i) / 8000));
  const state = { pred: 0, index: 0 };
  const bytes = encodeBlock(pcm, state);
  assert.equal(bytes.length, blockBytes(VOICE_BLOCK));
  assert.equal(bytes.length, 404);
  const back = decodeBlock(bytes, pcm.length);
  let sig = 0, err = 0;
  // After the first few samples (the step settling), the error is small against the signal.
  for (let i = 40; i < pcm.length; i++) { sig += pcm[i] ** 2; err += (pcm[i] - back[i]) ** 2; }
  const snr = 10 * Math.log10(sig / err);
  assert.ok(snr > 18, `SNR ${snr.toFixed(1)} dB`);
  // The next block starts where this one ended: it decodes on its own.
  const next = encodeBlock(pcm, state);
  const back2 = decodeBlock(next);
  assert.ok(Math.abs(back2[10] - pcm[10]) < 1500);
  // A short last block.
  assert.equal(decodeBlock(encodeBlock(pcm.subarray(0, 301)), 301).length, 301);
  const b64 = toBase64(bytes);
  assert.ok(b64.length <= VOICE_B64_MAX);
  assert.deepEqual(fromBase64(b64), bytes);
  for (const n of [0, 1, 2, 3, 4, 5]) assert.deepEqual(fromBase64(toBase64(bytes.subarray(0, n))), bytes.subarray(0, n));
  assert.equal(fromBase64('abc'), null);
  assert.equal(fromBase64('ab$='), null);
});

test('VHF voice on the wire: a talk block and the host\'s voice block take only what they should', () => {
  const a = toBase64(encodeBlock(new Int16Array(VOICE_BLOCK)));
  assert.deepEqual(decodeTalk(wire(encodeTalk({ ch: 16, n: 0, a, pw: 25 }))), { ch: 16, n: 0, a, pw: 25, e: false });
  assert.equal(decodeTalk(wire(encodeTalk({ ch: 16, n: 3, a, pw: 1, e: true }))).e, true);
  // Channel 70 is DSC only; the last block's mark is 1 or nothing.
  assert.equal(decodeTalk(wire({ ...encodeTalk({ ch: 70, n: 0, a, pw: 25 }) })), null);
  assert.equal(decodeTalk(wire({ ...encodeTalk({ ch: 16, n: 0, a, pw: 25 }), e: 2 })), null);
  for (const bad of [{ ch: 0, n: 0, a, pw: 25 }, { ch: 16, n: -1, a, pw: 25 }, { ch: 16, n: 0, a: 'x', pw: 25 }, { ch: 16, n: 0, a: 'A'.repeat(VOICE_B64_MAX + 4), pw: 25 }, { ch: 16, n: 0, a, pw: 5 }]) {
    assert.equal(decodeTalk(wire(encodeTalk(bad))), null, JSON.stringify(bad).slice(0, 60));
  }
  const v = decodeVoice(wire(encodeVoice({ seat: 2, from: 'Sea Cat', ch: 16, n: 0, a, pw: 25, at: [41.01, 29.02], ah: 35.04 })));
  assert.deepEqual({ seat: v.seat, from: v.from, at: v.at, ah: v.ah }, { seat: 2, from: 'SEA CAT', at: [41.01, 29.02], ah: 35 });
  assert.equal(decodeVoice(wire({ ...encodeVoice({ seat: 2, from: 'X', ch: 16, n: 0, a, pw: 25, at: [41, 29], ah: 35 }), ah: 500 })), null);
  // A set's call says its power; the host puts her antenna's height on it.
  assert.equal(decodeSay(wire(encodeSay({ text: 'Hello', ch: 16, pw: 1 }))).pw, 1);
  assert.equal(decodeSay(wire({ ...encodeSay({ text: 'Hello', ch: 16 }), pw: 7 })), null);
  assert.equal(decodeVhf(wire({ seat: 1, from: 'A', text: 'Hi', k: 1, ch: 16, at: [41, 29], ah: 22.3, pw: 25 })).ah, 22.3);
  assert.ok(NET_VERSION >= 13);
  assert.ok(MSG.talk && MSG.voice);
});

function exercise({ kind = 'peer' } = {}) {
  const hub = createHub({ kind });
  const x = { hub, ms: 0, stations: [], voice: [] };
  const host = x.host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed: 21, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x.ms });
  host.on('voice', (m) => x.voice.push(m));
  x.join = (id, ship = 'ferry') => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship, loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, voice: [] };
    st.on('start', (v) => { s.start = v; });
    st.on('voice', (m) => s.voice.push(m));
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  x.attach = (s) => {
    if (s.session || !s.start) return;
    s.session = createSession(istanbul, { seed: s.start.setup.seed, ...s.start.setup.opts, net: s.start.net });
    s.st.attach(s.session, { summary: () => ({ time: 0, rows: [] }) });
  };
  x.begin = () => {
    hub.flush();
    x.hs = createSession(istanbul, { seed: 21, ...OPTS, net: host.prepare() });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) x.attach(s);
  };
  x.run = (seconds, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      for (const s of x.stations) { s.st.tick(dt, x.ms); x.attach(s); }
      hub.flush();
    }
  };
  return x;
}

test('multiplayer VHF voice: the host passes a ship\'s voice on with where she is and how high her antennas are; one ship a channel', () => {
  const x = exercise();
  const a = x.join('a', 'ferry'), b = x.join('b', 'motorboat');
  x.begin();
  x.run(1);
  assert.ok(a.session && b.session, 'both runs');
  assert.equal(a.st.voice, true);
  assert.equal(x.host.voice, true);
  // Her ship's own antenna: the air draught of her ship (higher in the ferry than in the motor boat).
  assert.ok(a.session.dsc.antennaM > b.session.dsc.antennaM * 3, `${a.session.dsc.antennaM} / ${b.session.dsc.antennaM}`);
  const blk = toBase64(encodeBlock(new Int16Array(VOICE_BLOCK)));
  assert.ok(a.st.talk({ ch: 16, n: 0, a: blk, pw: 25 }));
  x.hub.flush();
  assert.equal(b.voice.length, 1, 'b hears a');
  assert.equal(a.voice.length, 0, 'not her own');
  assert.equal(x.voice.length, 1, 'the instructor\'s too');
  const v = b.voice[0];
  assert.equal(v.from, 'A');
  assert.equal(v.ch, 16);
  assert.ok(Math.abs(v.ah - a.session.dsc.antennaM) < 0.1, 'the host says how high her antennas are');
  assert.equal(v.at.length, 2);
  // b keys on 16 while a has it: the host does not pass it on.
  assert.ok(b.st.talk({ ch: 16, n: 0, a: blk, pw: 25 }));
  x.hub.flush();
  assert.equal(a.voice.length, 0, 'a still has the channel');
  // Another channel is free.
  assert.ok(b.st.talk({ ch: 6, n: 0, a: blk, pw: 1 }));
  x.hub.flush();
  assert.equal(a.voice.length, 1);
  assert.equal(a.voice[0].pw, 1);
  // a lets go (her last block): 16 is free at once.
  assert.ok(a.st.talk({ ch: 16, n: 1, a: blk, pw: 25, e: true }));
  x.hub.flush();
  assert.ok(b.st.talk({ ch: 16, n: 0, a: blk, pw: 25 }));
  x.hub.flush();
  assert.equal(a.voice.length, 2);
  // Silent past VOICE_HOLD_MS: free again (a key that was never let go).
  x.run((VOICE_HOLD_MS + 100) / 1000);
  assert.ok(a.st.talk({ ch: 16, n: 0, a: blk, pw: 25 }));
  x.hub.flush();
  assert.equal(b.voice.filter((m) => m.from === 'A').length, 3);
  // The instructor talks from her own ship.
  assert.ok(x.host.talk({ ch: 6, n: 0, a: blk, pw: 25 }));
  x.hub.flush();
  assert.equal(b.voice.at(-1).from, 'INSTRUCTOR');
  // A forged talk with a bad block: dropped.
  const before = b.voice.length;
  a.link.sendToHost(MSG.talk, { ch: 6, n: 0, a: '!!!!', pw: 25 });
  x.hub.flush();
  assert.equal(b.voice.length, before);
});

test('multiplayer VHF voice: no more blocks than a talker sends; none on relays', () => {
  const x = exercise();
  const a = x.join('a'), b = x.join('b');
  x.begin();
  x.run(1);
  const blk = toBase64(encodeBlock(new Int16Array(VOICE_BLOCK)));
  for (let n = 0; n < VOICE_BURST + 30; n++) a.st.talk({ ch: 16, n, a: blk, pw: 25 });
  x.hub.flush();
  assert.equal(b.voice.length, VOICE_BURST, 'a burst of them, then one each VOICE_GAP_MS');
  assert.equal(voiceOn({ transport: { kind: 'peer' } }), true);
  assert.equal(voiceOn({ transport: { kind: 'local' } }), true);
  assert.equal(voiceOn({ transport: { kind: 'nostr' } }), false);
  const r = exercise({ kind: 'nostr' });
  const c = r.join('c'), d = r.join('d');
  r.begin();
  r.run(1);
  assert.equal(c.st.voice, false);
  assert.equal(c.st.talk({ ch: 16, n: 0, a: blk, pw: 25 }), false);
  assert.equal(d.voice.length, 0);
});

test('multiplayer VHF voice: a ship talks on one channel at a time, and not for ever', () => {
  const x = exercise();
  const a = x.join('a'), b = x.join('b');
  x.begin();
  x.run(1);
  const blk = toBase64(encodeBlock(new Int16Array(VOICE_BLOCK)));
  const from = (s, who, ch) => s.voice.filter((m) => m.from === who && m.ch === ch).length;
  const say = (s, ch) => { assert.ok(s.st.talk({ ch, n: 1, a: blk, pw: 25 })); x.hub.flush(); };
  // a on 16, then on 6: her set is on one channel, so 16 is b's at once.
  say(a, 16);
  say(a, 6);
  say(b, 16);
  assert.equal(from(a, 'B', 16), 1, '16 let go when a went to 6');
  // a keeps 6 with a block every 500 ms (inside VOICE_HOLD_MS) up to VOICE_MAX_MS.
  const t6 = x.ms;
  let n = from(b, 'A', 6);
  while (x.ms + 500 - t6 < VOICE_MAX_MS) { x.ms += 500; say(a, 6); }
  assert.ok(from(b, 'A', 6) - n >= VOICE_MAX_MS / 500 - 2, 'heard all the while');
  // Past VOICE_MAX_MS: 6 is free and she is off the air for VOICE_REST_MS.
  n = from(b, 'A', 6);
  x.ms += 600;
  say(a, 6);
  assert.equal(from(b, 'A', 6), n, 'not passed on past VOICE_MAX_MS');
  say(b, 6);
  assert.equal(from(a, 'B', 6), 1, '6 is free for the others');
  const n16 = from(b, 'A', 16);
  x.ms += VOICE_REST_MS - 200;
  say(a, 16);
  assert.equal(from(b, 'A', 16), n16, 'still off the air');
  x.ms += 400;
  say(a, 16);
  assert.equal(from(b, 'A', 16), n16 + 1, 'back on after VOICE_REST_MS');
});

/** Just enough of Web Audio and the microphone for js/net/voice.js, recording what it does. */
function fakeAudio() {
  const log = { started: 0, contexts: [], tracks: [], gum: [], gains: [] };
  const param = () => { const p = { value: 1, ev: [], setTargetAtTime(v, t) { p.ev.push(['T', v, t]); }, setValueAtTime(v, t) { p.ev.push(['V', v, t]); }, cancelScheduledValues() {} }; return p; };
  const node = (extra = {}) => ({ connect(n) { return n; }, disconnect() {}, ...extra });
  class Ctx {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 48000; this.destination = node(); log.contexts.push(this); this.audioWorklet = { addModule: async () => {} }; }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createBiquadFilter() { return node({ frequency: param() }); }
    createWaveShaper() { return node(); }
    createGain() { const g = node({ gain: param() }); log.gains.push(g); return g; }
    createBuffer(c, len, rate) { const d = new Float32Array(len); return { duration: len / rate, getChannelData: () => d }; }
    createBufferSource() { return node({ start() { log.started++; }, stop() {} }); }
    createMediaStreamSource() { return node(); }
  }
  const saved = { AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, md: Object.getOwnPropertyDescriptor(globalThis.navigator, 'mediaDevices') };
  globalThis.AudioContext = Ctx;
  globalThis.AudioWorkletNode = class { constructor(c, name, o) { this.o = o; this.port = { posted: [], postMessage: (m) => this.port.posted.push(m) }; log.worklet = this; } connect(n) { return n; } disconnect() {} };
  Object.defineProperty(globalThis.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => new Promise((ok) => log.gum.push(() => { const t = { stopped: false, stop() { t.stopped = true; } }; log.tracks.push(t); ok({ getTracks: () => [t] }); })) } });
  log.restore = () => {
    globalThis.AudioContext = saved.AudioContext;
    globalThis.AudioWorkletNode = saved.AudioWorkletNode;
    if (saved.md) Object.defineProperty(globalThis.navigator, 'mediaDevices', saved.md); else delete globalThis.navigator.mediaDevices;
  };
  return log;
}

test('VHF voice in the page: a set that only listens plays nothing before a gesture; leaving lets the microphone and the audio go', async () => {
  const log = fakeAudio();
  try {
    const sent = [];
    const v = createVoice({ send: (b) => sent.push(b), workletUrl: 'x' });
    const m = { seat: 2, from: 'A', ch: 16, n: 0, a: toBase64(encodeBlock(new Int16Array(VOICE_BLOCK))) };
    // No gesture yet: the call is heard (who, which channel) but nothing is queued to blast out later.
    assert.equal(v.hear(m, 1), 'new');
    assert.equal(v.hear({ ...m, n: 1 }, 1), 'more');
    assert.equal(log.started, 0, 'no sound queued while the page may not play');
    assert.equal(v.state.rx.from, 'A');
    // A gesture: the next block plays.
    log.contexts[0].state = 'running';
    v.unlock();
    v.hear({ ...m, n: 2 }, 1);
    assert.ok(log.started >= 2, 'the hiss and the block');
    // The worklet has an output into the speakers (a node nothing pulls is not run everywhere).
    const p1 = v.press({ ch: 16, pw: 25 });
    await new Promise((r) => setImmediate(r));
    assert.equal(log.gum.length, 1, 'the microphone asked for');
    // Let go and pressed again while the browser asks: one call, one cut-off timer.
    v.release();
    const p2 = v.press({ ch: 16, pw: 25 });
    log.gum[0]();
    assert.equal(await p1, false);
    assert.equal(await p2, true);
    assert.equal(log.worklet.o.numberOfOutputs, 1);
    assert.deepEqual(log.worklet.port.posted.filter((x) => x.on).length, 1, 'one call keyed');
    v.release();
    // Leaving while the browser still asks for the microphone: allowed afterwards, it goes at once.
    v.close();
    assert.equal(log.tracks[0].stopped, true, 'the microphone let go');
    assert.equal(await v.press({ ch: 16, pw: 25 }), false, 'no more calls');
    assert.equal(v.hear({ ...m, seat: 3 }, 1), false);
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(log.contexts[0].state, 'closed', 'the audio context closed');
    // A new set: leaving while the browser asks for the microphone.
    const w = createVoice({ send: () => {}, workletUrl: 'x' });
    const p3 = w.press({ ch: 16, pw: 25 });
    await new Promise((r) => setImmediate(r));
    w.close();
    log.gum.at(-1)();
    assert.equal(await p3, false);
    assert.equal(log.tracks.at(-1).stopped, true, 'allowed after leaving: let go at once');
  } finally { log.restore(); }
});

test('VHF voice in the page: pressed again before the last call\'s tail is back from the audio thread, the new call still goes', async () => {
  const log = fakeAudio();
  try {
    const sent = [];
    const v = createVoice({ send: (b) => sent.push(b), workletUrl: 'x' });
    const block = (end, n = VOICE_BLOCK) => log.worklet.port.onmessage({ data: { pcm: new Int16Array(n).fill(4000), end } });
    const p1 = v.press({ ch: 16, pw: 25 });
    await new Promise((r) => setImmediate(r));
    log.gum[0]();
    assert.equal(await p1, true);
    block(false); block(false);
    v.release();
    // Pressed again on 12 at once: the audio thread has not yet sent the first call's last block.
    assert.equal(await v.press({ ch: 12, pw: 25 }), true);
    block(true, 120);
    block(false); block(false); block(false);
    v.release();
    block(true, 60);
    const on = (ch) => sent.filter((b) => b.ch === ch).map((b) => `${b.n}${b.e ? 'e' : ''}`);
    assert.deepEqual(on(16), ['0', '1', '2e'], 'the first call and its tail on 16');
    assert.deepEqual(on(12), ['0', '1', '2', '3e'], 'the second call, whole, on 12');
    assert.equal(v.state.blocks, 7);
    v.close();
  } finally { log.restore(); }
});

test('multiplayer VHF window: a call goes out from where her ship is; a ship out of her reach does not have it in her debrief', () => {
  const x = exercise();
  const a = x.join('a', 'ferry'), b = x.join('b', 'motorboat');
  const heard = [];
  b.st.on('vhf', (m) => heard.push(m));
  x.begin();
  x.run(1);
  assert.ok(a.st.say({ text: 'Hello all ships. Over.', pw: 25 }));
  x.hub.flush();
  const m = heard.at(-1);
  assert.equal(m.text, 'Hello all ships. Over.');
  assert.equal(m.at.length, 2, 'the host says where she was');
  assert.ok(Math.abs(m.ah - a.session.dsc.antennaM) < 0.1, 'and how high her antennas are');
  assert.equal(m.pw, 25);
  const noted = (text) => b.session.record.events.some((e) => e.kind === 'note' && e.text === `VHF, A: ${text}`);
  assert.ok(noted('Hello all ships. Over.'), 'b is within her reach');
  // The instructor's call, from her own ship.
  assert.ok(x.host.say('Instructor calling. Over.'));
  x.hub.flush();
  assert.equal(heard.at(-1).at.length, 2);
  assert.ok(Number.isFinite(heard.at(-1).ah));
  // A call from a degree of latitude (60 NM) away: out of reach of a motor boat's set.
  const far = [b.session.dsc.nav.lat + 1, b.session.dsc.nav.lon];
  x.hub.forge('host', 'b', MSG.vhf, encodeVhf({ seat: a.st.seat.seat, from: 'A', text: 'Far call.', k: 1, at: far, ah: 20, pw: 25 }));
  x.hub.flush();
  assert.equal(heard.at(-1).text, 'Far call.');
  assert.ok(!noted('Far call.'), 'not in her debrief');
  // A call that does not say where (an older host's): as before, every ship has it.
  x.hub.forge('host', 'b', MSG.vhf, encodeVhf({ seat: a.st.seat.seat, from: 'A', text: 'Old call.', k: 2 }));
  x.hub.flush();
  assert.ok(noted('Old call.'));
  // The instructor's voice after her run: not on the air.
  x.hs.result = { kind: 'ended', text: 'Ended.' };
  assert.equal(x.host.talk({ ch: 16, n: 0, a: toBase64(encodeBlock(new Int16Array(VOICE_BLOCK))), pw: 25 }), false);
});

test('VHF in the weather: rain\'s static shortens the reach, a rough sea hides a low antenna, a fog\'s inversion carries further', () => {
  const mast = antenna('container'), low = antenna('motorboat');
  const fair = vhfAir();
  // Fair weather: a standard atmosphere's reach, within a per cent.
  assert.ok(Math.abs(vhfRangeNm(mast, mast, 25, fair) / vhfRangeNm(mast, mast) - 1) < 0.01);
  assert.ok(Math.abs(vhfRangeNm(low, low, 25, fair) / vhfRangeNm(low, low) - 1) < 0.02);
  // A rough sea: a motor boat's antenna goes in the troughs, a ship's mast hardly.
  const rough = vhfAir({ sea: 'rough' });
  const lost = (h) => 1 - vhfRangeNm(h, h, 25, rough) / vhfRangeNm(h, h);
  assert.ok(lost(low) > 0.1, `motor boat ${lost(low)}`);
  assert.ok(lost(mast) < 0.03, `container ${lost(mast)}`);
  assert.ok(rough.fade > vhfAir({ sea: 'moderate' }).fade && fair.fade === 0, 'the roll fades a call in a seaway');
  // Rain: the static buries the edge of the reach sooner, and hisses and crackles.
  const rain = vhfAir({ precip: 'rain' }), heavy = vhfAir({ precip: 'heavy' });
  assert.ok(vhfRangeNm(mast, mast, 25, heavy) < vhfRangeNm(mast, mast, 25, rain) && vhfRangeNm(mast, mast, 25, rain) < vhfRangeNm(mast, mast, 25, fair));
  assert.ok(heavy.hiss > rain.hiss && rain.hiss > fair.hiss && fair.hiss === 0);
  assert.ok(heavy.crackle > rain.crackle && rain.crackle > fair.crackle && fair.crackle > 0, 'a crackle now and then even in fair weather');
  // Sea fog under an inversion: a little further. A fog bank only once it has closed in.
  assert.ok(vhfAir({ visibility: 'fog' }).reach > 1 && vhfAir({ visibility: 'haze' }).reach > 1);
  assert.equal(vhfAir({ visibility: 'bank' }).reach, 1);
  assert.equal(vhfAir({ visibility: 'bank', foggy: true }).reach, VHF_WEATHER.inversion.fog);
  // Her set hears in the weather where she is now.
  let w = { sea: 'calm', precip: 'none', visibility: 'clear' };
  const d = createDsc({ seed: 3, at: { lat: 40, lon: 28 }, antennaM: mast, weather: () => w });
  const reach = vhfRangeNm(mast, mast, 25, vhfAir(w));
  const at = [40 + (reach * 0.9) / 60, 28];
  assert.ok(d.signal({ at, ah: mast, pw: 25 }) > 0, 'heard in fair weather');
  w = { ...w, precip: 'heavy' };
  assert.equal(d.signal({ at, ah: mast, pw: 25 }), 0, 'not in heavy rain');
  assert.equal(d.air().hiss, VHF_WEATHER.rainHiss.heavy);
  // A run's set follows the run's weather (an instructor's inject).
  const s = createSession(istanbul, { ...OPTS, sea: 'calm' });
  assert.equal(s.dsc.air().waveM, VHF_WEATHER.waveM.calm);
  assert.ok(s.setWeather({ sea: 'rough', precip: 'heavy' }));
  assert.equal(s.dsc.air().waveM, VHF_WEATHER.waveM.rough);
  assert.equal(s.dsc.air().crackle, VHF_WEATHER.crackle.heavy);
});

test('VHF voice on the air: now and then a crackle or a word lost; never on a clear call with luck', () => {
  const log = fakeAudio();
  try {
    const m = { seat: 2, from: 'A', ch: 16, n: 0, a: toBase64(encodeBlock(new Int16Array(VOICE_BLOCK))) };
    const block = (v, n, q, air) => v.hear({ ...m, n }, q, air);
    // The air always breaks in (random 0): a word lost and a crackle on the block.
    const bad = createVoice({ send: () => {}, workletUrl: 'x', random: () => 0 });
    block(bad, 0, 0.5, vhfAir({ precip: 'heavy' }));
    log.contexts.at(-1).state = 'running';
    const before = log.gains.length;
    block(bad, 1, 0.5, vhfAir({ precip: 'heavy' }));
    const [voice, hiss, crackle] = log.gains.slice(before);
    assert.ok(crackle.gain.ev.some(([k, v]) => k === 'V' && v > 0), 'a crackle');
    assert.ok(voice.gain.ev.some(([k, v]) => k === 'T' && v === 0.05), 'a word lost');
    assert.ok(hiss.gain.ev.some(([k, v]) => k === 'T' && v === 0.35), 'the hiss over it');
    bad.close();
    // Never (random just under 1): the voice and its hiss, nothing else; heavy rain hisses more.
    const good = createVoice({ send: () => {}, workletUrl: 'x', random: () => 0.999 });
    block(good, 0, 1);
    log.contexts.at(-1).state = 'running';
    const b2 = log.gains.length;
    block(good, 1, 1);
    const [v2, h2, c2] = log.gains.slice(b2);
    assert.equal(c2.gain.ev.length, 0, 'no crackle');
    assert.ok(!v2.gain.ev.some(([, v]) => v === 0.05), 'no word lost');
    const fairHiss = h2.gain.ev.at(-1)[1];
    block(good, 2, 1, vhfAir({ precip: 'heavy' }));
    assert.ok(Math.abs(h2.gain.ev.at(-1)[1] - fairHiss - VHF_WEATHER.rainHiss.heavy) < 1e-9, 'rain hisses');
    // A rough sea: the call swells and fades with the roll.
    const seen = new Set();
    for (let n = 3; n < 3 + 50; n++) { log.contexts.at(-1).currentTime = n * 0.2; block(good, n, 0.3, vhfAir({ sea: 'rough' })); seen.add(Math.round(v2.gain.ev.at(-1)[1] * 100)); }
    assert.ok(seen.size > 5, `the voice's level moves with the roll (${[...seen]})`);
    good.close();
  } finally { log.restore(); }
});
