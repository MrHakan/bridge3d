/* ==========================================================================
   Bridge 3D — Radar PPI
   --------------------------------------------------------------------------
   A raster-scan X-band radar. The antenna turns at 24 rpm; each time it
   sweeps a bearing cell the echo along that ray is recomputed from the
   area's height grid (land above the radar horizon and not shadowed by
   nearer land), bridges, the traffic hulls and buoys, sea clutter that
   falls off with range and is reduced by the anti-clutter-sea control, and
   receiver noise set by the gain. The picture stays until the next sweep.

   This is a training model of radar behaviour, not a propagation model.
   ========================================================================== */

const RAD = Math.PI / 180;
const NM = 1852;
const EARTH_K = 1.33 * 6371000;     // effective earth radius for standard refraction

export const RADAR_RANGES = Object.freeze([
  { nm: 0.25, rings: 0.05 }, { nm: 0.5, rings: 0.1 }, { nm: 0.75, rings: 0.25 }, { nm: 1.5, rings: 0.25 },
  { nm: 3, rings: 0.5 }, { nm: 6, rings: 1 }, { nm: 12, rings: 2 }, { nm: 24, rings: 4 }
]);
export const PRESENTATIONS = Object.freeze(['H UP', 'N UP', 'C UP']);

export const BINS = 1024;
export const CELLS = 320;
const RPM = 24;
const BEAM_DEG = 1.2;
const SHADOW = new Float32Array(CELLS);   // per ray: highest land elevation angle before each cell

/** Radar horizon (m) for an antenna `ha` m and target `ht` m above the sea. */
export const radarHorizon = (ha, ht = 0) => Math.sqrt(2 * EARTH_K) * (Math.sqrt(Math.max(0, ha)) + Math.sqrt(Math.max(0, ht)));

function segmentHit(ox, oy, dx, dy, ax, ay, bx, by) {
  // Ray o + t·d (t ≥ 0) against segment a–b; returns t or −1.
  const ex = bx - ax, ey = by - ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((ax - ox) * ey - (ay - oy) * ex) / den;
  const u = ((ax - ox) * dy - (ay - oy) * dx) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : -1;
}

/**
 * Ray profile: echo strength 0…1 per range cell along true bearing `brg`.
 * Pure function of its inputs so tests can call it in node.
 */
export function echoRay(out, brg, rangeM, env) {
  const { own, heightAt, antenna, targets, bridges, buoys, sea, gain, stc, rng } = env;
  const se = Math.sin(brg * RAD), cn = Math.cos(brg * RAD);
  const cell = rangeM / CELLS;
  // Elevation angles (rad, small-angle) seen from the antenna over the curved
  // earth. The sea itself blocks up to its horizon; land blocks what lies behind it.
  const seaHorizon = Math.sqrt(2 * EARTH_K * Math.max(0.1, antenna));
  const seaElev = (r) => { const x = Math.min(r, seaHorizon); return (-antenna - (x * x) / (2 * EARTH_K)) / x; };
  let maxLand = -Infinity;
  const noiseLevel = Math.max(0, gain - 0.55) * 0.9;
  for (let c = 0; c < CELLS; c++) {
    const r = (c + 0.5) * cell;
    const e = own.e + se * r, n = own.n + cn * r;
    const g = heightAt(e, n);
    const drop = (r * r) / (2 * EARTH_K);
    // Highest elevation angle between the antenna and this cell: anything lower is hidden.
    const block = Math.max(maxLand, seaElev(r));
    SHADOW[c] = maxLand;
    let v = 0;
    if (g > 0.5) {
      const top = g + 6;   // buildings and trees above the bare ground
      const elev = (top - antenna - drop) / r;
      if (elev > block) {
        // Lit land: stronger where it rises towards the radar.
        const rise = Math.min(1, Math.max(0, (elev - block) * r / 25));
        v = 0.55 + 0.45 * rise;
      }
      if (elev > maxLand) maxLand = elev;
    } else if ((-antenna - drop) / r < maxLand) {
      v = 0;   // sea in the shadow of land
    } else {
      // Sea clutter: a short-range fan whose reach grows with the sea state.
      const reach = 600 + 1300 * sea;
      const clutter = sea * 0.85 * Math.exp(-r / reach) * (0.35 + 0.65 * rng());
      const suppressed = clutter * (1 - stc * Math.exp(-r / (reach * 1.6)));
      v = suppressed > 0.18 ? suppressed : 0;
      if (g > -0.5) v = Math.max(v, 0.25);  // drying banks and breakwaters
    }
    if (noiseLevel > 0 && rng() < noiseLevel * 0.06) v = Math.max(v, 0.2 + 0.4 * rng());
    out[c] = v;
  }
  // Bridges: decks and towers give a strong line where the ray crosses them, if not hidden.
  // Visible if above nearer land (cells before its own) and the sea horizon at its exact range.
  const visibleTop = (top, r, c) => (top - antenna - (r * r) / (2 * EARTH_K)) / r > Math.max(SHADOW[c], seaElev(r));
  for (const b of bridges) {
    const top = b.top ?? 30;
    for (let i = 2; i < b.length; i += 2) {
      const t = segmentHit(own.e, own.n, se, cn, b[i - 2], b[i - 1], b[i], b[i + 1]);
      if (t > 0 && t < rangeM) {
        const c = Math.floor(t / cell);
        if (!visibleTop(top, t, c)) continue;
        out[c] = Math.max(out[c], 0.95);
        if (c + 1 < CELLS) out[c + 1] = Math.max(out[c + 1], 0.7);
      }
    }
  }
  // Point targets: smeared over the horizontal beam width and the pulse length.
  const beam = (BEAM_DEG / 2) * RAD;
  const horizonOwn = Math.sqrt(2 * EARTH_K) * Math.sqrt(antenna);
  for (const t of [...targets, ...buoys]) {
    const de = t.e - own.e, dn = t.n - own.n;
    const r = Math.hypot(de, dn);
    if (r < 20 || r > rangeM) continue;
    if (r > horizonOwn + Math.sqrt(2 * EARTH_K) * Math.sqrt(t.height)) continue;
    let d = Math.atan2(de, dn) - brg * RAD;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const halfAngle = Math.atan2(t.size / 2, r) + beam;
    if (Math.abs(d) > halfAngle) continue;
    // Below the horizon or in the shadow of land in front?
    const c0 = Math.min(CELLS - 1, Math.floor(r / cell));
    if (!visibleTop(t.height, r, c0)) continue;
    const strength = Math.min(1, t.rcs * (1 - 0.4 * (Math.abs(d) / halfAngle)));
    if (strength * (0.4 + gain) < 0.12) continue;
    const span = Math.max(1, Math.ceil((t.size * 0.5 + 25) / cell));
    for (let c = c0; c < Math.min(CELLS, c0 + span); c++) out[c] = Math.max(out[c], strength);
  }
  // Gain scales everything; below the threshold an echo is not painted.
  for (let c = 0; c < CELLS; c++) {
    const v = out[c] * (0.35 + gain);
    out[c] = v < 0.16 ? 0 : Math.min(1, v);
  }
  return out;
}

/** Radar cross-section proxy 0…1 and visible size (m) for a ship spec. */
export function shipEcho(spec) {
  return { rcs: Math.min(1, 0.25 + spec.L / 200), size: spec.L, height: Math.max(4, spec.D - spec.T + Math.min(30, spec.L * 0.09)) };
}

export function createRadar(canvas, { onReady } = {}) {
  const ctx = canvas.getContext('2d');
  const image = document.createElement('canvas');
  const ictx = image.getContext('2d');
  let size = 0, img = null, data32 = null;
  // Overlay copy for the ECDIS: echoes only, transparent elsewhere, always north-up.
  const overlayCanvas = document.createElement('canvas');
  const octx = overlayCanvas.getContext('2d');
  let ovImg = null, ov32 = null;
  let pixBin = null, pixCell = null, buckets = null;
  const ray = new Float32Array(CELLS);
  let sweep = 0;                // antenna angle relative to the display's up (deg)
  let lastPresent = null;
  let palette = null;

  const state = {
    range: 4, presentation: 'H UP', gain: 0.6, sea: 0.4, rain: 0, offCentre: false,
    ebl: { on: true, bearing: 45 }, vrm: { on: true, range: NM }, cursor: null,
    trails: false, palette: 'night', standby: false
  };

  const COLOURS = {
    night: {
      surround: '#03060a',
      bg: [4, 9, 18],
      echo: [[115, 62, 6], [224, 152, 16], [255, 228, 72]],
      ring: 'rgba(54, 132, 92, 0.48)',
      ringOuter: 'rgba(84, 178, 126, 0.88)',
      tickMinor: 'rgba(62, 140, 98, 0.5)',
      tickMajor: 'rgba(112, 204, 150, 0.9)',
      text: '#92dfb2',
      textDim: '#5c9e78',
      textHi: '#d6fae4',
      boxBg: 'rgba(4, 9, 16, 0.72)',
      boxBorder: 'rgba(54, 120, 86, 0.36)',
      heading: 'rgba(220, 250, 232, 0.9)',
      stern: 'rgba(146, 210, 174, 0.42)',
      target: '#56dcff',
      own: '#d8f8e4',
      vrm: '#ffad42',
      sweepHead: 'rgba(255, 222, 118, 0.46)',
      sweepRgb: [255, 198, 66]
    },
    day: {
      surround: '#050a14',
      bg: [8, 20, 42],
      echo: [[132, 78, 8], [236, 170, 20], [255, 238, 96]],
      ring: 'rgba(84, 166, 126, 0.52)',
      ringOuter: 'rgba(122, 208, 162, 0.92)',
      tickMinor: 'rgba(90, 174, 132, 0.54)',
      tickMajor: 'rgba(154, 232, 188, 0.95)',
      text: '#c2f2d4',
      textDim: '#7bb594',
      textHi: '#f0fff5',
      boxBg: 'rgba(6, 14, 28, 0.72)',
      boxBorder: 'rgba(88, 164, 124, 0.4)',
      heading: 'rgba(246, 255, 250, 0.94)',
      stern: 'rgba(182, 232, 202, 0.48)',
      target: '#61e3ff',
      own: '#ffffff',
      vrm: '#ffbc54',
      sweepHead: 'rgba(255, 234, 140, 0.5)',
      sweepRgb: [255, 216, 94]
    }
  };
  const SWEEP_WEDGES = Object.freeze([
    [0, 3, 0.11], [3, 7, 0.075], [7, 13, 0.048], [13, 20, 0.028], [20, 29, 0.015], [29, 40, 0.007]
  ]);
  const MONO_FONT = 'ui-monospace, Menlo, Consolas, monospace';

  function layout() {
    // While the PPI is hidden (ECDIS-only layout) the acquisition raster keeps
    // its size, so the chart's radar overlay does not lose resolution.
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if ((!cw || !ch) && size) return;
    const w = cw || 640, h = ch || 640;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const s = Math.max(64, Math.floor(Math.min(w, h) * dpr * 0.9 / 2) * 2);
    if (s === size) return;
    size = s;
    image.width = image.height = size;
    img = ictx.createImageData(size, size);
    data32 = new Uint32Array(img.data.buffer);
    overlayCanvas.width = overlayCanvas.height = size;
    ovImg = octx.createImageData(size, size);
    ov32 = new Uint32Array(ovImg.data.buffer);
    pixBin = new Int16Array(size * size).fill(-1);
    pixCell = new Int16Array(size * size);
    const counts = new Int32Array(BINS);
    const half = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - half, dy = half - (y + 0.5);
        const r = Math.hypot(dx, dy) / half;
        if (r >= 1) continue;
        const a = (Math.atan2(dx, dy) / RAD + 360) % 360;
        const k = y * size + x;
        const b = Math.floor((a / 360) * BINS) % BINS;
        pixBin[k] = b;
        pixCell[k] = Math.min(CELLS - 1, Math.floor(r * CELLS));
        counts[b]++;
      }
    }
    buckets = Array.from({ length: BINS }, (_, b) => new Int32Array(counts[b]));
    const fill = new Int32Array(BINS);
    for (let k = 0; k < pixBin.length; k++) if (pixBin[k] >= 0) buckets[pixBin[k]][fill[pixBin[k]]++] = k;
    clearImage();
    onReady?.();
  }

  const pack = ([r, g, b], a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  let bgPx = 0, echoPx = [], overlayPx = [], sweepFills = [];
  function setPalette() {
    palette = COLOURS[state.palette] ?? COLOURS.night;
    bgPx = pack(palette.bg);
    echoPx = [];
    overlayPx = [];
    const [a, b, c] = palette.echo;
    const lerp = (p, q, u) => p.map((v, j) => Math.round(v + (q[j] - v) * u));
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const g = Math.pow(t, 0.88);
      const col = g < 0.5 ? lerp(a, b, g * 2) : lerp(b, c, (g - 0.5) * 2);
      echoPx.push(i === 0 ? bgPx : pack(col));
      overlayPx.push(i === 0 ? 0 : pack(col, Math.round(150 + 100 * t)));
    }
    const [sr, sg, sb] = palette.sweepRgb;
    sweepFills = SWEEP_WEDGES.map(([,, alpha]) => `rgba(${sr}, ${sg}, ${sb}, ${alpha})`);
  }
  setPalette();

  function clearImage() {
    if (!data32) return;
    for (let k = 0; k < data32.length; k++) data32[k] = pixBin[k] >= 0 ? bgPx : 0;
    ov32?.fill(0);
  }

  /** Display rotation: the true bearing at the top of the PPI. */
  function upBearing(own) {
    if (state.presentation === 'N UP') return 0;
    if (state.presentation === 'C UP') return lastPresent?.courseUp ?? own.heading;
    return own.heading;
  }

  /**
   * Advance the antenna by `dt` real seconds and paint the swept bins.
   * @param {object} env {own, heightAt, antenna, targets, bridges, buoys, rng}
   */
  function update(dt, env) {
    layout();
    if (!size || state.standby) return;
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const up = upBearing(env.own);
    const turn = Math.min(360, dt * RPM * 6);
    const from = sweep, to = sweep + turn;
    const sea = env.seaState ?? 0.5;
    const e = { ...env, sea, gain: state.gain, stc: state.sea };
    for (let a = from; a < to; a += 360 / BINS) {
      const b = Math.floor(((a % 360) / 360) * BINS) % BINS;
      echoRay(ray, up + (b + 0.5) * (360 / BINS), rangeM, e);
      const list = buckets[b];
      for (let i = 0; i < list.length; i++) {
        const k = list[i];
        const v = ray[pixCell[k]];
        data32[k] = echoPx[Math.round(v * 32)];
      }
      if (wantOverlay) {
        // The same ray into the north-up overlay bin it falls in.
        const bo = Math.floor(((((up + (b + 0.5) * (360 / BINS)) % 360) + 360) % 360) / 360 * BINS) % BINS;
        const lo = buckets[bo];
        for (let i = 0; i < lo.length; i++) ov32[lo[i]] = overlayPx[Math.round(ray[pixCell[lo[i]]] * 32)];
      }
    }
    sweep = to % 360;
  }

  /** Draw the PPI and overlays. `info` = {own, sensors, targets, ownLength}. */
  function draw(info) {
    layout();
    const W = canvas.width, H = canvas.height;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const P = palette;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = P.surround;
    ctx.fillRect(0, 0, W, H);
    if (!size) return;
    const cx = W / 2, cy = H / 2, R = size / 2;
    if (state.standby) {
      // Dimmed PPI bezel and framed standby indicator.
      ctx.strokeStyle = P.ring; ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 0.75 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
      const bw = 96 * dpr, bh = 32 * dpr;
      ctx.fillStyle = P.boxBg; ctx.strokeStyle = P.ringOuter; ctx.lineWidth = 1.2 * dpr;
      ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
      ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
      ctx.fillStyle = P.vrm; ctx.font = `700 ${14 * dpr}px ${MONO_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('STBY', cx, cy);
      return;
    }
    ictx.putImageData(img, 0, 0);
    ctx.drawImage(image, cx - R, cy - R);
    const own = info.own;
    const up = upBearing(own);
    lastPresent = { courseUp: lastPresent?.courseUp ?? own.heading };
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const k = R / rangeM;
    const toXY = (e, n) => {
      const de = e - own.e, dn = n - own.n;
      const c = Math.cos(up * RAD), s = Math.sin(up * RAD);
      return [cx + (de * c - dn * s) * k, cy - (de * s + dn * c) * k];
    };
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    // Faint sweep afterglow wedge + leading sweep trace (no extra offscreen passes).
    const swRad = (sweep - 90) * RAD;
    for (let i = 0; i < SWEEP_WEDGES.length; i++) {
      const a1 = swRad - SWEEP_WEDGES[i][0] * RAD;
      const a0 = swRad - SWEEP_WEDGES[i][1] * RAD;
      ctx.fillStyle = sweepFills[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = P.sweepHead; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(swRad) * R, cy + Math.sin(swRad) * R); ctx.stroke();
    // Subtle range rings.
    const ringM = RADAR_RANGES[state.range].rings * NM;
    ctx.strokeStyle = P.ring; ctx.lineWidth = 0.85 * dpr;
    for (let r = ringM; r < rangeM - 1; r += ringM) {
      ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, Math.PI * 2); ctx.stroke();
    }
    // Fine heading line and dashed stern line.
    const hd = (own.heading - up) * RAD;
    ctx.strokeStyle = P.heading; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(hd) * R, cy - Math.cos(hd) * R); ctx.stroke();
    ctx.strokeStyle = P.stern; ctx.setLineDash([3 * dpr, 5 * dpr]); ctx.lineWidth = 0.8 * dpr;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - Math.sin(hd) * R, cy + Math.cos(hd) * R); ctx.stroke(); ctx.setLineDash([]);
    // EBL / VRM.
    ctx.strokeStyle = P.vrm; ctx.lineWidth = 1.1 * dpr;
    if (state.vrm.on) { ctx.setLineDash([7 * dpr, 4 * dpr]); ctx.beginPath(); ctx.arc(cx, cy, state.vrm.range * k, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    if (state.ebl.on) {
      const a = (state.ebl.bearing - up) * RAD;
      ctx.setLineDash([10 * dpr, 4 * dpr, 2 * dpr, 4 * dpr]);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(a) * R, cy - Math.cos(a) * R); ctx.stroke(); ctx.setLineDash([]);
    }
    // Tracked targets: circle on the echo, true vector, label.
    for (const t of info.tracked ?? []) {
      const [x, y] = toXY(t.e, t.n);
      const danger = t.danger;
      ctx.strokeStyle = danger ? '#ff4d4d' : P.target; ctx.lineWidth = (danger ? 1.8 : 1.3) * dpr;
      ctx.beginPath(); ctx.arc(x, y, 6.5 * dpr, 0, Math.PI * 2); ctx.stroke();
      const len = t.sog * 0.514444 * 60 * (info.vectorMin ?? 6);
      const [vx, vy] = toXY(t.e + Math.sin(t.cog * RAD) * len, t.n + Math.cos(t.cog * RAD) * len);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(vx, vy); ctx.stroke();
      if (t.label) { ctx.fillStyle = ctx.strokeStyle; ctx.font = `${9.5 * dpr}px ${MONO_FONT}`; ctx.textAlign = 'left'; ctx.fillText(t.label, x + 9 * dpr, y - 8 * dpr); }
    }
    // Own ship reticle and ground vector.
    ctx.strokeStyle = P.own; ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath(); ctx.arc(cx, cy, 3 * dpr, 0, Math.PI * 2); ctx.stroke();
    const sog = info.sensors?.sog ?? 0, cog = info.sensors?.cog ?? own.heading;
    const len = sog * 0.514444 * 60 * (info.vectorMin ?? 6) * k;
    const ca = (cog - up) * RAD;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(ca) * len, cy - Math.cos(ca) * len); ctx.stroke();
    ctx.restore();

    // Bearing scale ring with 5° minor ticks, 10° major ticks and 30° labels.
    ctx.strokeStyle = P.ringOuter; ctx.lineWidth = 1.25 * dpr;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    const labelR = R + Math.max(11 * dpr, Math.min(16 * dpr, Math.min(cx, cy) - R - 5.5 * dpr));
    ctx.fillStyle = P.text;
    ctx.font = `600 ${9.5 * dpr}px ${MONO_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let b = 0; b < 360; b += 5) {
      const a = (b - up) * RAD;
      const sa = Math.sin(a), ca0 = Math.cos(a);
      const is30 = b % 30 === 0;
      const is10 = b % 10 === 0;
      ctx.strokeStyle = is30 ? P.text : is10 ? P.tickMajor : P.tickMinor;
      ctx.lineWidth = (is30 ? 1.4 : is10 ? 1.05 : 0.75) * dpr;
      const tick = (is30 ? 7.5 : is10 ? 5.5 : 3) * dpr;
      ctx.beginPath();
      ctx.moveTo(cx + sa * R, cy - ca0 * R);
      ctx.lineTo(cx + sa * (R + tick), cy - ca0 * (R + tick));
      ctx.stroke();
      if (is30) ctx.fillText(String(b).padStart(3, '0'), cx + sa * labelR, cy - ca0 * labelR);
    }
    // Lubber mark on the bearing bezel at own ship's heading.
    ctx.strokeStyle = P.heading; ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(hd) * (R - 3 * dpr), cy - Math.cos(hd) * (R - 3 * dpr));
    ctx.lineTo(cx + Math.sin(hd) * (R + 6 * dpr), cy - Math.cos(hd) * (R + 6 * dpr));
    ctx.stroke();

    // Clean corner text blocks.
    const pad = 8 * dpr, bxPad = 6 * dpr, lh = 13.5 * dpr;
    const drawCornerBox = (x, y, w, h) => {
      ctx.fillStyle = P.boxBg;
      ctx.strokeStyle = P.boxBorder;
      ctx.lineWidth = 1 * dpr;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    };
    ctx.textBaseline = 'alphabetic';
    // Top-left: range, rings, presentation.
    const tlW = 104 * dpr, tlH = 3 * lh + 8 * dpr;
    drawCornerBox(pad, pad, tlW, tlH);
    ctx.textAlign = 'left';
    ctx.fillStyle = P.textHi; ctx.font = `700 ${12 * dpr}px ${MONO_FONT}`;
    ctx.fillText(`${RADAR_RANGES[state.range].nm} NM`, pad + bxPad, pad + lh + 1 * dpr);
    ctx.fillStyle = P.text; ctx.font = `500 ${10 * dpr}px ${MONO_FONT}`;
    ctx.fillText(`${RADAR_RANGES[state.range].rings} NM RINGS`, pad + bxPad, pad + 2 * lh + 2 * dpr);
    ctx.fillStyle = P.textDim;
    ctx.fillText(`${state.presentation}  RM`, pad + bxPad, pad + 3 * lh + 2 * dpr);
    // Top-right: band, gain, sea clutter.
    const trW = 78 * dpr, trH = 3 * lh + 8 * dpr;
    drawCornerBox(W - pad - trW, pad, trW, trH);
    ctx.textAlign = 'right';
    ctx.fillStyle = P.textHi; ctx.font = `700 ${10.5 * dpr}px ${MONO_FONT}`;
    ctx.fillText('X-BAND', W - pad - bxPad, pad + lh + 1 * dpr);
    ctx.fillStyle = P.text; ctx.font = `500 ${10 * dpr}px ${MONO_FONT}`;
    ctx.fillText(`GAIN ${String(Math.round(state.gain * 100)).padStart(3, ' ')}`, W - pad - bxPad, pad + 2 * lh + 2 * dpr);
    ctx.fillText(`SEA  ${String(Math.round(state.sea * 100)).padStart(3, ' ')}`, W - pad - bxPad, pad + 3 * lh + 2 * dpr);
    // Bottom-left: EBL / VRM readouts when active.
    if (state.ebl.on || state.vrm.on) {
      const rows = (state.ebl.on ? 1 : 0) + (state.vrm.on ? 1 : 0);
      const blW = 112 * dpr, blH = rows * lh + 8 * dpr;
      const blY = H - pad - blH;
      drawCornerBox(pad, blY, blW, blH);
      ctx.textAlign = 'left';
      ctx.fillStyle = P.vrm; ctx.font = `600 ${10.5 * dpr}px ${MONO_FONT}`;
      let y = blY + lh + 1 * dpr;
      if (state.ebl.on) { ctx.fillText(`EBL ${state.ebl.bearing.toFixed(1).padStart(5, '0')}°T`, pad + bxPad, y); y += lh; }
      if (state.vrm.on) ctx.fillText(`VRM ${(state.vrm.range / NM).toFixed(3)} NM`, pad + bxPad, y);
    }
    // Bottom-right: HDG / SOG.
    if (info.sensors) {
      const brW = 104 * dpr, brH = 2 * lh + 8 * dpr;
      const brY = H - pad - brH;
      drawCornerBox(W - pad - brW, brY, brW, brH);
      ctx.textAlign = 'right';
      ctx.fillStyle = P.textHi; ctx.font = `600 ${10.5 * dpr}px ${MONO_FONT}`;
      ctx.fillText(`HDG ${info.sensors.hdg.toFixed(1).padStart(5, '0')}°`, W - pad - bxPad, brY + lh + 1 * dpr);
      ctx.fillStyle = P.text;
      ctx.fillText(`SOG ${info.sensors.sog.toFixed(1).padStart(4, ' ')} kn`, W - pad - bxPad, brY + 2 * lh + 1 * dpr);
    }
    if (state.cursor) {
      const [x, y] = state.cursor;
      const cxp = x * dpr, cyp = y * dpr;
      ctx.strokeStyle = P.heading; ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(cxp - 9 * dpr, cyp); ctx.lineTo(cxp - 3 * dpr, cyp);
      ctx.moveTo(cxp + 3 * dpr, cyp); ctx.lineTo(cxp + 9 * dpr, cyp);
      ctx.moveTo(cxp, cyp - 9 * dpr); ctx.lineTo(cxp, cyp - 3 * dpr);
      ctx.moveTo(cxp, cyp + 3 * dpr); ctx.lineTo(cxp, cyp + 9 * dpr);
      ctx.stroke();
    }
  }

  /** Screen (CSS px) → {bearing, range} from own ship, or null outside the PPI. */
  function measure(x, y, own) {
    layout();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cx = canvas.width / 2 / dpr, cy = canvas.height / 2 / dpr, R = size / 2 / dpr;
    const dx = x - cx, dy = cy - y;
    const r = Math.hypot(dx, dy);
    if (r > R) return null;
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const up = upBearing(own);
    return { bearing: (Math.atan2(dx, dy) / RAD + up + 360) % 360, range: (r / R) * rangeM };
  }

  let wantOverlay = false;
  /** North-up echo picture for the chart overlay; null until switched on. */
  function overlay(own, on) {
    if (on && !wantOverlay) ov32?.fill(0);
    wantOverlay = !!on;
    if (!on || !ovImg) return null;
    octx.putImageData(ovImg, 0, 0);
    return { canvas: overlayCanvas, e: own.e, n: own.n, up: 0, rangeM: RADAR_RANGES[state.range].nm * NM };
  }

  return {
    state, update, draw, measure, layout, overlay,
    setPalette(p) { state.palette = p; setPalette(); clearImage(); },
    setRange(i) { state.range = Math.max(0, Math.min(RADAR_RANGES.length - 1, i)); clearImage(); },
    setPresentation(p, own) { state.presentation = p; if (p === 'C UP') lastPresent = { courseUp: own?.heading ?? 0 }; clearImage(); },
    clear: clearImage,
    get sweep() { return sweep; }
  };
}
