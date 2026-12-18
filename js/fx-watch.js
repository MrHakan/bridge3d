// Full FX on a machine too slow for it (#159). The page feeds the interval of every frame it draws the 3D view
// in. After 10 s of drawing (the models and shaders load then), when more than half the frames of 5 s take over
// 33 ms (a median under 30 frames a second), the watch fires once and the page offers Lite FX. No allocation
// per frame: a few numbers.

export const FX_WATCH = {
  limitMs: 33,      // a frame slower than 30 a second
  windowMs: 5000,   // judged over 5 s of drawing
  graceMs: 10000,   // the first 10 s drawn do not count
  gapMs: 3000       // a longer gap is a stall (a dialog, a load), not a frame: start again. A software
                    // renderer's 1 s frames still count
};

export function createFxWatch({ limitMs = FX_WATCH.limitMs, windowMs = FX_WATCH.windowMs, graceMs = FX_WATCH.graceMs, gapMs = FX_WATCH.gapMs } = {}) {
  let n = 0, slow = 0, sum = 0, grace = graceMs, fired = false;
  const reset = () => { n = 0; slow = 0; sum = 0; };
  return {
    /** One drawn frame's interval (ms). Returns the window's frames a second the one time it fires, else 0. */
    frame(dt) {
      if (fired) return 0;
      if (!(dt > 0) || dt > gapMs) { reset(); return 0; }
      if (grace > 0) { grace -= dt; return 0; }
      n++;
      sum += dt;
      if (dt > limitMs) slow++;
      if (sum < windowMs) return 0;
      const fps = (1000 * n) / sum, over = slow * 2 > n;
      reset();
      if (!over) return 0;
      fired = true;
      return fps;
    },
    /** The 3D view is not drawn (another layout, a hidden page): the next window starts afresh. */
    reset,
    get fired() { return fired; }
  };
}
