/* ==========================================================================
   The telegraph handle: press and hold it, pull it ahead or astern. It is
   heavy: it sits in each order's detent until pulled past it, goes one order
   at a time (no flick from full astern to full ahead), lags the pointer a
   little, and knocks at each detent (a short low clunk). Let go, and the
   order it is in is set. Astern to the left, ahead to the right, as the
   order bar under it. The buttons and the keys work as before (the handle is
   a pointer's way to the same orders, hidden from assistive technology). DOM
   and Web Audio only; js/main.js wires it.

   · LEVER_GUIDE            – its feel
   · createTelegraphLever() – the handle on an element
   ========================================================================== */

export const LEVER_GUIDE = Object.freeze({
  /** Pulled this far past a detent (× the gap between two) before it leaves it. */
  pastFrac: 0.6,
  /** One detent at the most in this long (ms): a full sweep of eight takes over a second. */
  stepMs: 140,
  /** How fast the handle follows into a detent (1/s), and how far it strains towards the pointer (× gap). */
  ease: 16, strain: 0.3,
  /** Room at the slot's ends (px). */
  padPx: 9
});

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** A short low clunk, as a heavy handle drops into a detent (Web Audio, made on the first press). */
export function createKnock() {
  let ctx = null, noise = null;
  return {
    unlock() {
      try {
        ctx ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        if (!noise) {
          noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
          const d = noise.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
        }
      } catch { ctx = null; }
    },
    play() {
      if (!ctx || ctx.state !== 'running') return;
      const at = ctx.currentTime + 0.005;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(120, at);
      o.frequency.exponentialRampToValueAtTime(55, at + 0.09);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.16, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
      o.connect(g).connect(ctx.destination);
      o.start(at); o.stop(at + 0.12);
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
      n.buffer = noise;
      f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2;
      ng.gain.value = 0.05;
      n.connect(f).connect(ng).connect(ctx.destination);
      n.start(at);
    }
  };
}

/**
 * The handle on `root`. `orders` left to right (astern first), each { order }; `current()` the order now;
 * `set(order)` on letting go in another detent; `knock()` at each detent passed; `pending(order|null)` as
 * the detent under the held handle changes (null when let go).
 */
export function createTelegraphLever(root, { orders, current, set, knock = createKnock(), pending = () => {} }) {
  const G = LEVER_GUIDE, N = orders.length;
  const at_ = (i) => `calc(${G.padPx}px + (100% - ${2 * G.padPx}px) * ${(i / (N - 1)).toFixed(4)})`;
  root.innerHTML = `<i class="tg-slot"></i>${orders.map((o, i) => `<i class="tg-tick${o.order === 0 ? ' tg-stop' : ''}" style="left:${at_(i)}"></i>`).join('')}<b class="tg-handle"></b>`;
  const handle = root.querySelector('.tg-handle');
  const indexOf = (order) => Math.max(0, orders.findIndex((o) => o.order === order));
  let at = indexOf(current()), pos = at, aim = at, drag = null, raf = 0, last = 0, lastStep = 0, shown = -1;
  const toIndex = (x) => {
    const r = root.getBoundingClientRect();
    return clamp(((x - r.left - G.padPx) / Math.max(1, r.width - 2 * G.padPx)) * (N - 1), 0, N - 1);
  };
  function paint() {
    const p = Math.round(pos * 1000) / 1000;
    if (p === shown) return;
    shown = p;
    handle.style.left = at_(p);
  }
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (drag && now - lastStep >= G.stepMs) {
      const d = aim > at + G.pastFrac ? 1 : aim < at - G.pastFrac ? -1 : 0;
      if (d) {
        at += d;
        lastStep = now;
        knock.play();
        pending(orders[at].order);
      }
    }
    const want = at + (drag ? clamp(aim - at, -G.strain, G.strain) : 0);
    pos += (want - pos) * (1 - Math.exp(-G.ease * dt));
    if (!drag && Math.abs(want - pos) < 0.002) pos = want;
    paint();
    if (drag || pos !== want) raf = requestAnimationFrame(tick);
    else last = 0;
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(tick); };
  root.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || root.getAttribute('aria-disabled') === 'true') return;
    ev.preventDefault();
    knock.unlock();
    root.setPointerCapture?.(ev.pointerId);
    drag = { id: ev.pointerId };
    at = indexOf(current());
    aim = toIndex(ev.clientX);
    // The first pull is as heavy as the next.
    lastStep = performance.now();
    root.classList.add('tg-held');
    pending(orders[at].order);
    run();
  });
  root.addEventListener('pointermove', (ev) => { if (drag && ev.pointerId === drag.id) aim = toIndex(ev.clientX); });
  const release = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag = null;
    root.classList.remove('tg-held');
    pending(null);
    const order = orders[at].order;
    if (order !== current()) set(order);
    // (Refused, e.g. by the crew's gate: back to the order she has.)
    at = indexOf(current());
    run();
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  return {
    /** The order set elsewhere (keys, buttons, the crew): the handle goes there, unless it is held. */
    sync() {
      if (drag) return;
      const i = indexOf(current());
      if (i !== at) { at = i; run(); }
    },
    get held() { return !!drag; }
  };
}
