/**
 * The sextant in her hand (celestial navigation, js/celestial-drill.js): the instrument drawn beside its
 * telescope, worked as it is. The index arm drags along the arc (the clamp pressed: whole degrees and more),
 * the micrometer drum turns for the minutes, and the light's way through it is shown: from the body to the
 * index mirror on the arm, to the horizon glass, to the telescope. The arm turns half the angle it reads.
 */

const NS = 'http://www.w3.org/2000/svg';
const RAD = Math.PI / 180;

/** The drawing's frame: the arm's pivot (the index mirror), the arc's radius, the drum's scale (units a minute). */
export const TOOL = Object.freeze({ w: 270, h: 292, px: 142, py: 46, r: 164, drumUnit: 11, drumY: 250 });

/** The arm's turn on the drawing (deg, clockwise) for a reading (′): 0° at the right end, 120° at the left. */
export const armTurn = (readingMin) => readingMin / 60 / 2 - 30;

/** The reading (′) the arm points at with the pointer at x, y (drawing units): what a drag along the arc sets. */
export function readingAt(x, y) {
  const right = Math.atan2(x - TOOL.px, y - TOOL.py) / RAD;
  return (30 - right) * 2 * 60;
}

/**
 * The image's place with the sextant rocked `roll` (deg) about the line of sight, off where it stands upright
 * (deg): it swings along an arc, lowest upright, which is how the true vertical is found.
 */
export function rocked(readingMin, roll) {
  const h = readingMin / 60 * RAD, r = roll * RAD;
  const u = -Math.sin(h) * Math.cos(h) * (1 - Math.cos(r)), n = Math.sin(h) * Math.sin(r);
  return { side: (n * Math.cos(r) - u * Math.sin(r)) / RAD, up: (u * Math.cos(r) + n * Math.sin(r)) / RAD };
}

const at = (deg, r) => {
  const a = (30 - deg / 2) * RAD;
  return [(TOOL.px + r * Math.sin(a)).toFixed(1), (TOOL.py + r * Math.cos(a)).toFixed(1)];
};

function drawing() {
  const { w, h, px, py, r, drumUnit: u, drumY } = TOOL;
  const ticks = [], fives = [], nums = [];
  for (let d = -4; d <= 124; d++) {
    const [x1, y1] = at(d, r - 9), [x2, y2] = at(d, r - (d % 5 ? 5 : 0));
    (d % 5 ? ticks : fives).push(`M${x1} ${y1}L${x2} ${y2}`);
    if (d >= 0 && d % 10 === 0) { const [x, y] = at(d, r + 7); nums.push(`<text x="${x}" y="${y}">${d}</text>`); }
  }
  const drum = [], dn = [];
  for (let m = -8; m <= 68; m++) {
    drum.push(`M${m * u} 0V${m % 5 ? 7 : 12}`);
    if (m % 5 === 0) dn.push(`<text x="${m * u}" y="23">${(m + 60) % 60}</text>`);
  }
  const arc = (rr, a, b) => { const [x1, y1] = at(a, rr), [x2, y2] = at(b, rr); return `M${x1} ${y1}A${rr} ${rr} 0 0 1 ${x2} ${y2}`; };
  const [lx, ly] = at(122, r - 12), [rx, ry] = at(-2, r - 12), [mx, my] = at(60, r - 12);
  return `<svg xmlns="${NS}" viewBox="0 0 ${w} ${h}">
    <g class="sx-body3">
      <path class="sx-frame" d="M${px} ${py}L${lx} ${ly}M${px} ${py}L${rx} ${ry}M${px - 40} ${py + 74}H${px + 40}M${px - 40} ${py + 74}L${mx} ${my}L${px + 40} ${py + 74}"/>
      <path class="sx-limb" d="${arc(r - 3, -5, 125)}"/>
      <path class="sx-tick" d="${ticks.join('')}"/><path class="sx-tick sx-five" d="${fives.join('')}"/>
      <g class="sx-num">${nums.join('')}</g>
      <g class="sx-ray"><path class="sx-ray-in" d="M${px} ${py}H${px - 128}"/><path d="M${px} ${py}L66 100H206"/></g>
      <path class="sx-star" d="M0-7L1.8-1.8L7 0L1.8 1.8L0 7L-1.8 1.8L-7 0L-1.8-1.8Z"/>
      <path class="sx-frame sx-thin" d="M66 113L108 116M206 112L180 116"/>
      <rect class="sx-glass" x="61" y="86" width="6" height="28" rx="1" transform="rotate(20 64 100)"/>
      <g class="sx-scope"><rect x="176" y="92" width="58" height="16" rx="3"/><rect x="168" y="89" width="12" height="22" rx="2"/><rect x="232" y="90" width="12" height="20" rx="4"/></g>
      <g class="sx-arm">
        <path class="sx-grip" d="M${px - 24} ${py + 60}H${px + 24}V${py + r + 26}H${px - 24}Z"/>
        <path class="sx-bar" d="M${px - 6} ${py}L${px - 9} ${py + r - 26}H${px + 9}L${px + 6} ${py}Z"/>
        <path class="sx-bar" d="M${px - 17} ${py + r - 28}H${px + 17}V${py + r + 1}H${px + 10}V${py + r - 14}H${px - 10}V${py + r + 1}H${px - 17}Z"/>
        <path class="sx-index" d="M${px} ${py + r - 15}V${py + r - 1}"/>
        <rect class="sx-clamp" x="${px - 13}" y="${py + r + 13}" width="26" height="10" rx="4"/>
        <circle class="sx-pivot" cx="${px}" cy="${py}" r="9"/>
        <rect class="sx-glass" x="${px - 3}" y="${py - 15}" width="6" height="30" rx="1" transform="rotate(50 ${px} ${py})"/>
      </g>
    </g>
    <g class="sx-drum">
      <rect class="sx-drum-face" x="36" y="${drumY}" width="${w - 58}" height="30" rx="5"/>
      <svg x="38" y="${drumY + 1}" width="${w - 62}" height="28"><g class="sx-drum-strip"><path d="${drum.join('')}"/>${dn.join('')}</g></svg>
      <path class="sx-index" d="M${36 + (w - 58) / 2} ${drumY - 4}V${drumY + 13}"/>
    </g>
  </svg>`;
}

/**
 * The instrument in `root`. `get()`: its reading (′); `set(min)`: a reading set by the arm or the drum.
 * `paint(readingMin, roll)` draws it when either has changed.
 */
export function createSextantTool(root, { get, set }) {
  root.innerHTML = drawing();
  const svg = root.firstElementChild, q = (c) => svg.querySelector(c);
  const arm = q('.sx-arm'), strip = q('.sx-drum-strip'), body = q('.sx-body3'), ray = q('.sx-ray-in'), star = q('.sx-star');
  const drum = q('.sx-drum'), mid = (TOOL.w - 62) / 2;
  let drag = null, shown = NaN, tilt = NaN;
  const point = (ev) => {
    const b = svg.getBoundingClientRect(), k = TOOL.w / b.width;
    return [(ev.clientX - b.left) * k, (ev.clientY - b.top) * k];
  };
  const start = (kind) => (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const [x, y] = point(ev);
    // From where it is taken hold of: the arm does not jump to the pointer.
    drag = { kind, x, from: get(), at: readingAt(x, y) };
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    root.dataset.held = kind;
  };
  const move = (ev) => {
    if (!drag) return;
    const [x, y] = point(ev);
    set(drag.kind === 'arm' ? drag.from + readingAt(x, y) - drag.at : drag.from - (x - drag.x) / TOOL.drumUnit);
  };
  const end = () => { drag = null; delete root.dataset.held; };
  for (const [el, kind] of [[arm, 'arm'], [drum, 'drum']]) {
    el.addEventListener('pointerdown', start(kind));
    el.addEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, end);
  }
  return {
    paint(readingMin, roll = 0) {
      if (readingMin !== shown) {
        shown = readingMin;
        const { px, py } = TOOL, deg = readingMin / 60, a = deg * RAD;
        arm.setAttribute('transform', `rotate(${armTurn(readingMin).toFixed(3)} ${px} ${py})`);
        const m = ((readingMin % 60) + 60) % 60;
        strip.setAttribute('transform', `translate(${(mid - m * TOOL.drumUnit).toFixed(1)} 0)`);
        // The body stands the reading above the line of sight, which is level, to the left.
        const len = Math.min(128, deg > 1 ? (py - 10) / Math.sin(Math.min(90, deg) * RAD) : 128);
        const x = px - Math.cos(a) * len, y = py - Math.sin(a) * len;
        ray.setAttribute('d', `M${px} ${py}L${x.toFixed(1)} ${y.toFixed(1)}`);
        star.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      }
      if (roll !== tilt) { tilt = roll; body.setAttribute('transform', roll ? `rotate(${roll.toFixed(2)} 206 100)` : ''); }
    }
  };
}
