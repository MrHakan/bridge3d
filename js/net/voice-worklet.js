// The VHF voice's microphone side, in the audio thread: the set's input band-limited and taken down to
// 8 kHz, in 100 ms blocks of 16-bit samples while the key is pressed (js/net/voice.js sends them).

const RATE = 8000, BLOCK = 800;

class VhfTx extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.buf = new Int16Array(BLOCK);
    this.n = 0;
    this.pos = 0; this.acc = 0; this.cnt = 0; this.lp = 0; this.lp2 = 0;
    this.step = RATE / sampleRate;
    // Two one-pole low-passes at 3.4 kHz before taking every (sampleRate / 8000)th sample.
    this.alpha = 1 - Math.exp((-2 * Math.PI * 3400) / sampleRate);
    this.port.onmessage = (e) => {
      if (e.data?.on && !this.on) { this.on = true; this.n = 0; this.pos = 0; this.acc = 0; this.cnt = 0; this.lp = 0; this.lp2 = 0; }
      else if (!e.data?.on && this.on) { this.on = false; this.flush(true); }
    };
  }

  flush(end) {
    const pcm = this.buf.slice(0, this.n);
    this.port.postMessage({ pcm, end }, [pcm.buffer]);
    this.n = 0;
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!this.on || !ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.lp += this.alpha * (ch[i] - this.lp);
      this.lp2 += this.alpha * (this.lp - this.lp2);
      this.acc += this.lp2; this.cnt++;
      this.pos += this.step;
      if (this.pos < 1) continue;
      this.pos -= 1;
      const v = Math.round((this.acc / this.cnt) * 32767);
      this.acc = 0; this.cnt = 0;
      this.buf[this.n++] = v < -32768 ? -32768 : v > 32767 ? 32767 : v;
      if (this.n === BLOCK) this.flush(false);
    }
    return true;
  }
}

registerProcessor('vhf-tx', VhfTx);
