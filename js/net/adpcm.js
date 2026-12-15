// The VHF voice on the wire: 8 kHz speech in IMA ADPCM (4 bits a sample, 32 kbit/s), as base64. Each block
// starts with its own predictor and step, so a block lost on the way costs that block alone.
// No DOM: js/net/voice.js records and plays it; the tests run it in node.

/** Samples a second: the VHF voice band (300–3000 Hz) fits in 8 kHz. */
export const VOICE_RATE = 8000;
/** Samples a block: 100 ms. */
export const VOICE_BLOCK = 800;
/** A block's bytes on the wire: its 4-byte head and two samples a byte. */
export const blockBytes = (samples) => 4 + Math.ceil(samples / 2);

const STEPS = Int16Array.from([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97,
  107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
  876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428,
  4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350,
  22385, 24623, 27086, 29794, 32767
]);
const INDEX = Int8Array.from([-1, -1, -1, -1, 2, 4, 6, 8]);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** One block: 16-bit samples in, its bytes out. `state` ({ pred, index }) carries on to the next block. */
export function encodeBlock(pcm, state = { pred: 0, index: 0 }) {
  const out = new Uint8Array(blockBytes(pcm.length));
  let pred = clamp(state.pred | 0, -32768, 32767), index = clamp(state.index | 0, 0, 88);
  out[0] = pred & 0xff; out[1] = (pred >> 8) & 0xff; out[2] = index; out[3] = 0;
  for (let i = 0; i < pcm.length; i++) {
    const step = STEPS[index];
    let diff = pcm[i] - pred, code = 0;
    if (diff < 0) { code = 8; diff = -diff; }
    let delta = step >> 3;
    if (diff >= step) { code |= 4; diff -= step; delta += step; }
    if (diff >= step >> 1) { code |= 2; diff -= step >> 1; delta += step >> 1; }
    if (diff >= step >> 2) { code |= 1; delta += step >> 2; }
    pred = clamp(code & 8 ? pred - delta : pred + delta, -32768, 32767);
    index = clamp(index + INDEX[code & 7], 0, 88);
    out[4 + (i >> 1)] |= i & 1 ? code << 4 : code;
  }
  state.pred = pred; state.index = index;
  return out;
}

/** One block's bytes in, its 16-bit samples out (`samples` of them: the last block of a call is shorter). */
export function decodeBlock(bytes, samples = (bytes.length - 4) * 2) {
  const out = new Int16Array(Math.max(0, Math.min(samples, (bytes.length - 4) * 2)));
  let pred = (bytes[0] | (bytes[1] << 8)) << 16 >> 16, index = clamp(bytes[2], 0, 88);
  for (let i = 0; i < out.length; i++) {
    const code = i & 1 ? bytes[4 + (i >> 1)] >> 4 : bytes[4 + (i >> 1)] & 15, step = STEPS[index];
    let delta = step >> 3;
    if (code & 4) delta += step;
    if (code & 2) delta += step >> 1;
    if (code & 1) delta += step >> 2;
    pred = clamp(code & 8 ? pred - delta : pred + delta, -32768, 32767);
    index = clamp(index + INDEX[code & 7], 0, 88);
    out[i] = pred;
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_AT = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64_AT[B64.charCodeAt(i)] = i;

/** Bytes as base64 (no Buffer, no btoa: the same in node, the page and a worker). */
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return s;
}

/** Base64 back to bytes; null for anything that is not base64. */
export function fromBase64(s) {
  if (typeof s !== 'string' || s.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  for (let i = 0, o = 0; i < s.length; i += 4) {
    const n = (B64_AT[s.charCodeAt(i)] << 18) | (B64_AT[s.charCodeAt(i + 1)] << 12) | (Math.max(0, B64_AT[s.charCodeAt(i + 2)]) << 6) | Math.max(0, B64_AT[s.charCodeAt(i + 3)]);
    out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
