/* ==========================================================================
   Bridge 3D — VHF voice (Web Audio)
   --------------------------------------------------------------------------
   Press to talk on the GMDSS set's RT: the microphone (asked for at the
   first press), 8 kHz in 100 ms blocks of IMA ADPCM (js/net/adpcm.js) to
   the exercise's host, which passes them on (js/net/session.js). What other
   ships say comes out as a VHF set's loudspeaker does: the voice band only,
   a hiss that rises as the caller nears the edge of her reach
   (js/gmdss/vhf.js), and the squelch's tail when she lets go. One set
   talks or listens, not both: while she transmits she hears nothing.
   ========================================================================== */

import { VOICE_RATE, encodeBlock, decodeBlock, toBase64, fromBase64 } from './adpcm.js';

export const VOICE_GUIDE = Object.freeze({
  txMaxS: 60,    // the key held this long lets go by itself: a stuck key does not hold the channel (this simulator's)
  micIdleS: 30,  // the microphone let go this long after the last call (the browser's mic light goes out)
  leadS: 0.15,   // what is heard waits this long first, for the blocks' jitter on the link
  gapS: 0.5,     // no block for this long: the call is over (its last one lost)
  tailS: 0.16    // the squelch's tail at a call's end
});

/**
 * @param {object} o
 * @param {(block:{ch:number, n:number, a:string, pw:number, e:boolean}) => void} o.send  a block on the air
 * @param {(state:{tx:boolean, rx:{seat:number, from:string, ch:number, q:number}|null, error:string|null}) => void} [o.onState]
 */
export function createVoice({ send, onState = () => {}, workletUrl = new URL('./voice-worklet.js', import.meta.url).href }) {
  let ctx = null, mic = null, node = null, input = null, opening = null, keyed = false, call = null;
  let txTimer = 0, idleTimer = 0, noise = null;
  const streams = new Map();
  // blocks: sent; heard: heard; level: the loudest sample of her call (0–1).
  const state = { tx: false, rx: null, error: null, blocks: 0, heard: 0, level: 0 };
  const tell = () => onState(state);

  function context() {
    if (!ctx) ctx = new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  /** The microphone and its worklet, once (again after it was let go). */
  function open() {
    opening ??= (async () => {
      const c = context();
      if (!navigator.mediaDevices?.getUserMedia || !c.audioWorklet) throw new Error('This browser has no microphone input for the VHF.');
      mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (!node) {
        await c.audioWorklet.addModule(workletUrl);
        node = new AudioWorkletNode(c, 'vhf-tx', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
        node.port.onmessage = (e) => block(e.data);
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
    if (!call) return;
    const bytes = encodeBlock(pcm, call.enc);
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    state.level = Math.max(state.level, peak / 32768);
    send({ ch: call.ch, n: call.n++, a: toBase64(bytes), pw: call.pw, e: !!end });
    state.blocks++;
    if (end) call = null;
  }

  /** The key pressed: her set transmits on channel `ch` at `pw` W until `release`. Resolves false if it cannot. */
  async function press({ ch, pw }) {
    if (keyed) return true;
    keyed = true;
    clearTimeout(idleTimer);
    // Her own set falls quiet: what it was hearing is cut off.
    for (const seat of [...streams.keys()]) stop(seat, false);
    call = { ch, pw, n: 0, enc: { pred: 0, index: 0 } };
    state.tx = true; state.error = null; state.level = 0;
    tell();
    try { await open(); }
    catch (err) {
      keyed = false; call = null; state.tx = false;
      state.error = err?.name === 'NotAllowedError' ? 'The microphone is blocked for this site: allow it in the browser to talk on the VHF.' : String(err?.message ?? err);
      tell();
      return false;
    }
    // Let go while the microphone opened: nothing was said.
    if (!keyed) { call = null; idle(); return false; }
    node.port.postMessage({ on: true });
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
    if (!node) call = null;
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
    const voice = c.createGain(), hiss = c.createGain();
    hiss.gain.value = 0;
    const src = c.createBufferSource();
    src.buffer = hissBuffer(c); src.loop = true;
    src.connect(hiss);
    voice.connect(drive);
    hiss.connect(drive);
    drive.connect(hp).connect(lp).connect(c.destination);
    src.start();
    return { voice, hiss, src, out: lp };
  }

  /**
   * A block of another ship's voice her set hears (`q`: how well, 0–1, js/gmdss/vhf.js `vhfSignal`), with
   * who it is (`seat`, `from`) and its channel.
   */
  function hear(m, q) {
    if (keyed || !(q > 0)) return false;
    const bytes = fromBase64(m.a);
    if (!bytes || bytes.length < 4) return false;
    const c = context();
    let s = streams.get(m.seat);
    if (!s) { s = { next: 0, sp: speaker(c), end: 0 }; streams.set(m.seat, s); }
    const pcm = decodeBlock(bytes);
    const t0 = c.currentTime;
    // The hiss: faint on a clear call, as loud as the voice at the edge of her reach.
    s.sp.hiss.gain.setTargetAtTime(0.03 + 0.5 * (1 - q) ** 1.5, t0, 0.05);
    s.sp.voice.gain.setTargetAtTime(0.5 + 0.5 * q, t0, 0.05);
    if (pcm.length) {
      const buf = c.createBuffer(1, pcm.length, VOICE_RATE);
      const d = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(s.sp.voice);
      // Behind by more than a block: start again from now (a late burst would pile up the delay).
      if (s.next < t0 + 0.02 || s.next > t0 + VOICE_GUIDE.leadS + 0.3) s.next = t0 + VOICE_GUIDE.leadS;
      src.start(s.next);
      s.next += buf.duration;
    }
    state.heard++;
    state.rx = { seat: m.seat, from: m.from, ch: m.ch, q };
    tell();
    clearTimeout(s.end);
    if (m.e) s.end = setTimeout(() => stop(m.seat, true), Math.max(0, (s.next - c.currentTime) * 1000));
    else s.end = setTimeout(() => stop(m.seat, true), VOICE_GUIDE.gapS * 1000 + Math.max(0, (s.next - c.currentTime) * 1000));
    return true;
  }

  /** A caller's call over: the squelch's tail (`tail`), then her loudspeaker goes. */
  function stop(seat, tail) {
    const s = streams.get(seat);
    if (!s) return;
    streams.delete(seat);
    clearTimeout(s.end);
    const t = ctx.currentTime;
    s.sp.voice.gain.setValueAtTime(0, t);
    if (tail) {
      s.sp.hiss.gain.setValueAtTime(0.35, t);
      s.sp.hiss.gain.setValueAtTime(0, t + VOICE_GUIDE.tailS);
    } else s.sp.hiss.gain.setValueAtTime(0, t);
    s.sp.src.stop(t + VOICE_GUIDE.tailS + 0.05);
    setTimeout(() => s.sp.out.disconnect(), (VOICE_GUIDE.tailS + 0.1) * 1000);
    if (state.rx?.seat === seat) { state.rx = null; tell(); }
  }

  /** The exercise left: the key let go, every loudspeaker quiet, the microphone let go. */
  function close() {
    release();
    for (const seat of [...streams.keys()]) stop(seat, false);
    clearTimeout(idleTimer);
    letMicGo();
  }

  return { press, release, hear, close, state, get keyed() { return keyed; } };
}
