/* ==========================================================================
   Bridge 3D — VHF voice (Web Audio)
   --------------------------------------------------------------------------
   Press to talk on the GMDSS set's RT: the microphone (asked for at the
   first press), 8 kHz in 100 ms blocks of IMA ADPCM (js/net/adpcm.js) to
   the exercise's host, which passes them on (js/net/session.js). What other
   ships say comes out as a VHF set's loudspeaker does: the voice band only,
   a hiss that rises as the caller nears the edge of her reach
   (js/gmdss/vhf.js), and the squelch's tail when she lets go. Now and then
   the air breaks in: a crackle (often in rain: precipitation static), a
   word lost (often near the edge of the reach), a call that fades and
   swells as the ships roll in a seaway (js/gmdss/vhf.js `vhfAir`). One set
   talks or listens, not both: while she transmits she hears nothing.
   ========================================================================== */

import { VOICE_RATE, encodeBlock, decodeBlock, toBase64, fromBase64 } from './adpcm.js';
import { VHF_WEATHER } from '../gmdss/vhf.js';
import { audioContext, output } from '../sound-out.js';

export const VOICE_GUIDE = Object.freeze({
  txMaxS: 60,    // the key held this long lets go by itself: a stuck key does not hold the channel (this simulator's)
  micIdleS: 30,  // the microphone let go this long after the last call (the browser's mic light goes out)
  leadS: 0.15,   // what is heard waits this long first, for the blocks' jitter on the link
  gapS: 0.5,     // no block for this long: the call is over (its last one lost)
  tailS: 0.16,   // the squelch's tail at a call's end
  // A word lost: per second heard, in fair air and more near the edge of the reach (and in a seaway),
  // and how long (s). This simulator's.
  dropPerS: 1 / 90, dropEdgePerS: 0.25, dropRollPerS: 0.05, dropS: [0.08, 0.25],
  // A crackle: a few clicks this far apart (s); stronger the weaker the call.
  clicks: [3, 7], clickGapS: [0.015, 0.06]
});

/**
 * @param {object} o
 * @param {(block:{ch:number, n:number, a:string, pw:number, e:boolean}) => void} o.send  a block on the air
 * @param {(state:{tx:boolean, rx:{seat:number, from:string, ch:number, q:number}|null, error:string|null}) => void} [o.onState]
 */
export function createVoice({ send, onState = () => {}, workletUrl = new URL('./voice-worklet.js', import.meta.url).href, random = Math.random }) {
  let ctx = null, mic = null, node = null, sink = null, input = null, opening = null, keyed = false, call = null;
  let txTimer = 0, idleTimer = 0, noise = null, closed = false, presses = 0;
  // A call let go whose last block is still to come back from the audio thread (the worklet keeps order).
  let tail = null, live = false;
  const streams = new Map();
  // blocks: sent; heard: heard; level: the loudest sample of her call (0–1).
  const state = { tx: false, rx: null, error: null, blocks: 0, heard: 0, level: 0 };
  const tell = () => onState(state);

  function context() {
    if (!ctx) ctx = audioContext();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  /** A user gesture: browsers only start audio from one, so a set that only listens can play what it hears. */
  function unlock() {
    if (!closed) context();
  }

  /** The microphone and its worklet, once (again after it was let go). */
  function open() {
    opening ??= (async () => {
      const c = context();
      if (!navigator.mediaDevices?.getUserMedia || !c.audioWorklet) throw new Error('This browser has no microphone input for the VHF.');
      mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      // Left while the browser asked for the microphone: it goes again at once.
      if (closed) throw new Error('closed');
      if (!node) {
        await c.audioWorklet.addModule(workletUrl);
        if (closed) throw new Error('closed');
        // One output into a silent gain to the speakers: a node nothing pulls is not run by every browser.
        node = new AudioWorkletNode(c, 'vhf-tx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
        node.port.onmessage = (e) => block(e.data);
        sink = c.createGain();
        sink.gain.value = 0;
        node.connect(sink).connect(c.destination);
      }
      input = c.createMediaStreamSource(mic);
      input.connect(node);
    })().catch((err) => {
      opening = null;
      mic?.getTracks().forEach((t) => t.stop());
      mic = null;
      throw err;
    });
    return opening;
  }

  function letMicGo() {
    if (keyed) return;
    input?.disconnect();
    input = null;
    mic?.getTracks().forEach((t) => t.stop());
    mic = null;
    opening = null;
  }

  function block({ pcm, end }) {
    // Blocks come back in order: a let-go call's, up to its end, before the next call's.
    const c = tail ?? call;
    if (!c) return;
    const bytes = encodeBlock(pcm, c.enc);
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    state.level = Math.max(state.level, peak / 32768);
    send({ ch: c.ch, n: c.n++, a: toBase64(bytes), pw: c.pw, e: !!end });
    state.blocks++;
    if (!end) return;
    if (c === tail) tail = null;
    else call = null;
  }

  /** The key pressed: her set transmits on channel `ch` at `pw` W until `release`. Resolves false if it cannot. */
  async function press({ ch, pw }) {
    if (keyed) return true;
    if (closed) return false;
    keyed = true;
    const seq = ++presses;
    clearTimeout(idleTimer);
    // Her own set falls quiet: what it was hearing is cut off.
    for (const seat of [...streams.keys()]) stop(seat, false);
    call = { ch, pw, n: 0, enc: { pred: 0, index: 0 } };
    state.tx = true; state.error = null; state.level = 0;
    tell();
    try { await open(); }
    catch (err) {
      if (closed) return false;
      // A later press already holds the key: this one's failure is not hers.
      if (seq !== presses) return false;
      keyed = false; call = null; state.tx = false;
      state.error = err?.name === 'NotAllowedError' ? 'The microphone is blocked for this site: allow it in the browser to talk on the VHF.'
        : err?.name === 'NotFoundError' ? 'No microphone found: plug one in to talk on the VHF.'
        : String(err?.message ?? err);
      tell();
      return false;
    }
    // Let go (or pressed again) while the microphone opened: this press says nothing.
    if (closed || seq !== presses) return false;
    if (!keyed) { call = null; idle(); return false; }
    node.port.postMessage({ on: true });
    live = true;
    clearTimeout(txTimer);
    txTimer = setTimeout(release, VOICE_GUIDE.txMaxS * 1000);
    return true;
  }

  function idle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(letMicGo, VOICE_GUIDE.micIdleS * 1000);
  }

  /** The key let go: the call's last block goes, and the set listens again. */
  function release() {
    if (!keyed) return;
    keyed = false;
    clearTimeout(txTimer);
    node?.port.postMessage({ on: false });
    // On the air, its last block is to come; never on (the microphone still opening), it is done.
    if (live && node) tail = call;
    live = false;
    call = null;
    state.tx = false;
    tell();
    idle();
  }

  /** White noise, once: the set's hiss and its squelch tail. */
  function hissBuffer(c) {
    if (noise) return noise;
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 0x2545f491;
    for (let i = 0; i < d.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; d[i] = ((seed >>> 0) / 4294967296) * 2 - 1; }
    return noise;
  }

  /** A loudspeaker for one caller: the voice band (300–3000 Hz), a little overdriven, and its hiss. */
  function speaker(c) {
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    const drive = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; curve[i] = Math.tanh(1.8 * x) / Math.tanh(1.8); }
    drive.curve = curve;
    const voice = c.createGain(), hiss = c.createGain(), crackle = c.createGain();
    hiss.gain.value = 0;
    crackle.gain.value = 0;
    const src = c.createBufferSource();
    src.buffer = hissBuffer(c); src.loop = true;
    src.connect(hiss);
    src.connect(crackle);
    voice.connect(drive);
    hiss.connect(drive);
    crackle.connect(drive);
    drive.connect(hp).connect(lp).connect(output(c));
    src.start();
    return { voice, hiss, crackle, src, out: lp };
  }

  const between = ([a, b]) => a + random() * (b - a);

  /**
   * What the air does to a block from `t` for `d` s heard at `q` in the weather's `air`: the roll's fade,
   * now and then a crackle or a word lost. Before the block plays; `s.quietTo`: a word lost runs to then.
   */
  function onAir(s, t, d, q, air) {
    const sp = s.sp, weak = 1 - q;
    const hiss = 0.03 + 0.5 * weak ** 1.5 + (air?.hiss ?? 0);
    // The roll: a clear call hardly shows it, a weak one fades with it.
    const depth = (air?.fade ?? 0) * (0.3 + 0.7 * weak);
    const roll = 1 - depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / VHF_WEATHER.rollS));
    if (t >= s.quietTo) {
      sp.hiss.gain.setTargetAtTime(hiss, t, 0.05);
      sp.voice.gain.setTargetAtTime((0.5 + 0.5 * q) * roll, t, 0.05);
    }
    const G = VOICE_GUIDE;
    if (random() < d * (G.dropPerS + G.dropEdgePerS * weak ** 2 + G.dropRollPerS * (air?.fade ?? 0))) {
      const at = t + random() * d, len = between(G.dropS);
      sp.voice.gain.setTargetAtTime(0.05, at, 0.01);
      sp.hiss.gain.setTargetAtTime(0.35, at, 0.01);
      sp.voice.gain.setTargetAtTime((0.5 + 0.5 * q) * roll, at + len, 0.03);
      sp.hiss.gain.setTargetAtTime(hiss, at + len, 0.03);
      s.quietTo = at + len + 0.05;
    }
    if (random() < d * (air?.crackle ?? VHF_WEATHER.crackle.none) * (1 + 2 * weak)) {
      let at = t + random() * d;
      const n = Math.round(between(G.clicks));
      for (let i = 0; i < n; i++) {
        sp.crackle.gain.setValueAtTime((0.4 + 0.6 * random()) * (0.5 + 0.5 * weak), at);
        sp.crackle.gain.setTargetAtTime(0, at + 0.003, 0.006);
        at += between(G.clickGapS);
      }
    }
  }

  /**
   * A block of another ship's voice her set hears (`q`: how well, 0–1, js/gmdss/vhf.js `vhfSignal`), with
   * who it is (`seat`, `from`) and its channel; `air`: the weather on the air (js/gmdss/vhf.js `vhfAir`).
   */
  function hear(m, q, air = null) {
    if (closed || keyed || !(q > 0)) return false;
    const bytes = fromBase64(m.a);
    if (!bytes || bytes.length < 4) return false;
    const c = context();
    let s = streams.get(m.seat), fresh = false;
    if (!s) { s = { next: 0, sp: null, end: 0, quietTo: 0 }; streams.set(m.seat, s); fresh = true; }
    // No sound until a gesture has let the page play it: what comes before is not piled up for later.
    const live = c.state === 'running';
    if (live && !s.sp) s.sp = speaker(c);
    const pcm = decodeBlock(bytes);
    const t0 = c.currentTime;
    if (pcm.length && s.sp && live) {
      const buf = c.createBuffer(1, pcm.length, VOICE_RATE);
      const d = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(s.sp.voice);
      // Behind by more than a block: start again from now (a late burst would pile up the delay).
      if (s.next < t0 + 0.02 || s.next > t0 + VOICE_GUIDE.leadS + 0.3) s.next = t0 + VOICE_GUIDE.leadS;
      // The hiss (faint on a clear call, as loud as the voice at the edge of her reach) and the air.
      onAir(s, s.next, buf.duration, q, air);
      src.start(s.next);
      s.next += buf.duration;
    }
    state.heard++;
    state.rx = { seat: m.seat, from: m.from, ch: m.ch, q };
    tell();
    clearTimeout(s.end);
    const left = live ? Math.max(0, (s.next - c.currentTime) * 1000) : 0;
    s.end = setTimeout(() => stop(m.seat, true), m.e ? left : VOICE_GUIDE.gapS * 1000 + left);
    return fresh ? 'new' : 'more';
  }

  /** A caller's call over: the squelch's tail (`tail`), then her loudspeaker goes. */
  function stop(seat, tail) {
    const s = streams.get(seat);
    if (!s) return;
    streams.delete(seat);
    clearTimeout(s.end);
    if (s.sp) {
      const t = ctx.currentTime, sp = s.sp;
      sp.voice.gain.cancelScheduledValues(t);
      sp.voice.gain.setValueAtTime(0, t);
      sp.hiss.gain.cancelScheduledValues(t);
      sp.crackle.gain.cancelScheduledValues(t);
      sp.crackle.gain.setValueAtTime(0, t);
      if (tail) {
        sp.hiss.gain.setValueAtTime(0.35, t);
        sp.hiss.gain.setValueAtTime(0, t + VOICE_GUIDE.tailS);
      } else sp.hiss.gain.setValueAtTime(0, t);
      sp.src.stop(t + VOICE_GUIDE.tailS + 0.05);
      setTimeout(() => sp.out.disconnect(), (VOICE_GUIDE.tailS + 0.1) * 1000);
    }
    if (state.rx?.seat === seat) { state.rx = null; tell(); }
  }

  /** Her run over: the key let go and the microphone with it, now; the set still hears. */
  function micOff() {
    release();
    clearTimeout(idleTimer);
    letMicGo();
  }

  /** The exercise left: the key let go, every loudspeaker quiet, the microphone let go. */
  function close() {
    if (closed) return;
    release();
    closed = true;
    for (const seat of [...streams.keys()]) stop(seat, false);
    clearTimeout(idleTimer);
    clearTimeout(txTimer);
    letMicGo();
    call = tail = null;
    node?.disconnect();
    sink?.disconnect();
    // The tails have had their time: the page's audio for the voice goes.
    const c = ctx;
    ctx = node = sink = noise = null;
    if (c) setTimeout(() => c.close?.().catch(() => {}), (VOICE_GUIDE.tailS + 0.2) * 1000);
  }

  return { press, release, hear, close, micOff, unlock, state, get keyed() { return keyed; }, get closed() { return closed; } };
}
