/**
 * A display worked by hand: the chart and the radar picture. One finger (or the mouse) drags it, two
 * fingers open or close its range, and the wheel steps the range. The display takes the gesture, so the
 * page behind it stays still (with `touch-action: none` on the element, styles.css).
 */

/** How far (px) a press may stray and still be a click: a finger rolls as it lifts. */
export const SLOP = Object.freeze({ mouse: 4, pen: 6, touch: 8 });
/** Two fingers opened or closed by this factor step the range once. */
export const PINCH_STEP = 1.35;

/**
 * A quick drag on `el` is no fling. Until a fling has run out (about a quarter of a second) Chromium drops the
 * click of the next tap, wherever on the page it lands: a chart dragged, then RADAR tapped, stayed the chart.
 */
export function noFling(el) {
  el.addEventListener('touchmove', (ev) => { if (ev.cancelable) ev.preventDefault(); }, { passive: false });
}

/**
 * @param {HTMLElement} el
 * @param {object} h
 * @param {(x:number, y:number, again:boolean) => void} h.start pressed at a point (client px); `again`: the
 *   same gesture taken up afresh, a finger having joined or left it or the range having stepped
 * @param {(dx:number, dy:number, x:number, y:number) => void} h.move dragged this far from the last start
 * @param {(o:{click:boolean, x:number, y:number}) => void} h.end let go; `click`: it never was a drag
 * @param {(dir:number) => void} [h.pinch] the fingers opened (−1, a smaller range) or closed (+1)
 */
export function dragSurface(el, { start, move, end, pinch }) {
  const held = new Map(); // pointerId -> [x, y]
  let x0 = 0, y0 = 0, slop = SLOP.mouse, moved = false, sliding = false, gap = 0, dropUntil = -1;
  const centre = () => {
    let x = 0, y = 0;
    for (const p of held.values()) { x += p[0]; y += p[1]; }
    return [x / held.size, y / held.size];
  };
  const spread = () => { const [a, b] = held.values(); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const take = (again) => {
    [x0, y0] = centre();
    gap = held.size > 1 ? Math.max(1, spread()) : 0;
    start(x0, y0, again);
  };

  noFling(el);
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    // A first finger down: whatever was held before was lost without a word.
    if (ev.isPrimary && held.size) held.clear();
    if (held.size > 1) return;
    dropUntil = -1;
    held.set(ev.pointerId, [ev.clientX, ev.clientY]);
    try { el.setPointerCapture(ev.pointerId); } catch { /* a pointer the page does not track */ }
    if (held.size === 1) { moved = sliding = false; slop = SLOP[ev.pointerType] ?? SLOP.mouse; take(false); return; }
    // The second finger: never a click from here on.
    moved = true;
    take(true);
  });
  el.addEventListener('pointermove', (ev) => {
    const p = held.get(ev.pointerId);
    if (!p) return;
    p[0] = ev.clientX; p[1] = ev.clientY;
    const [x, y] = centre();
    // Two fingers that only open or close stray more than one that points.
    if (sliding || Math.hypot(x - x0, y - y0) >= slop * held.size) {
      moved = sliding = true;
      move(x - x0, y - y0, x, y);
    }
    if (!gap || !pinch) return;
    const k = spread() / gap;
    if (k < PINCH_STEP && k > 1 / PINCH_STEP) return;
    pinch(k > 1 ? -1 : 1);
    take(true);
  });
  const letGo = (ev) => {
    if (!held.has(ev.pointerId)) return;
    const [x, y] = centre();
    held.delete(ev.pointerId);
    // One finger of two lifted: the other carries on from where it is.
    if (held.size) { take(true); return; }
    // The browser's own click after a drag is not one; after a short drag by finger it comes a little later.
    if (moved) dropUntil = ev.timeStamp + 400;
    end({ click: !moved && ev.type === 'pointerup', x, y });
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, letGo);
  el.addEventListener('click', (ev) => {
    if (!ev.isTrusted || ev.timeStamp > dropUntil) return;
    dropUntil = -1;
    ev.stopImmediatePropagation();
  }, true);
}

/** The wheel's travel (px) for one step of the range, the shortest time between two (ms), and the pause that ends a turn of it. */
export const WHEEL = Object.freeze({ step: 100, gapMs: 120, idleMs: 250 });

/** The way a wheel event turns: with Shift held a Mac sends the turn as a sideways one. */
export const wheelTurn = (ev) => ev.deltaY || (ev.shiftKey ? ev.deltaX : 0);

/**
 * Steps out of wheel events: −1, 0 or +1 for each. A mouse's notch is a step. A trackpad sends dozens of
 * small turns for one stroke of the fingers: the first is a step and the rest add up to the next, or one
 * stroke would run through every range there is.
 */
export function wheelSteps() {
  let sum = 0, last = -Infinity, stepped = -Infinity;
  return (ev) => {
    const now = ev.timeStamp;
    // Mostly sideways: a stroke across the display, not a turn of the wheel.
    if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return 0;
    // Lines, pages, and a trackpad's pinch (Ctrl) in small units.
    const d = ev.deltaY * (ev.deltaMode === 1 ? 40 : ev.deltaMode === 2 ? 400 : ev.ctrlKey ? 10 : 1);
    if (!d) return 0;
    const fresh = now - last > WHEEL.idleMs || (sum !== 0 && Math.sign(d) !== Math.sign(sum));
    last = now;
    sum = fresh ? Math.sign(d) * WHEEL.step : Math.max(-WHEEL.step, Math.min(WHEEL.step, sum + d));
    if (Math.abs(sum) < WHEEL.step || (!fresh && now - stepped < WHEEL.gapMs)) return 0;
    const dir = Math.sign(sum);
    // A hair left over keeps the turn's sense, so a turn back counts at once.
    sum = dir * 1e-6;
    stepped = now;
    return dir;
  };
}
