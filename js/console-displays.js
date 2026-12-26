/* The two displays on the 3D bridge console: the ECDIS to port and the radar to
   starboard, either side of a clear sightline down the centre. Each shows the
   picture its station draws (js/ecdis.js, js/radar.js) with a status strip and
   a data column around it, the way a type-approved console lays them out. */

import { clip } from './alarm-log.js';

/** Metres in the console's frame (+y up the tilted face); the left display mirrors the right. */
export const DISPLAY = Object.freeze({ inner: 0.44, outer: 1.44, top: 0.28, bottom: -0.28 });

// Each display has its own texture, 1024 × 576 (16:9, like the faces above), half that in Lite. The one
// looked at close up (`setDetail`) is painted at DETAIL times that, the other not at all meanwhile.
const TH = 576, HALF = 1024, DETAIL = 2;
const STRIP = 46, PAD = 10, BODY_Y = STRIP + 14, BODY_H = TH - BODY_Y - PAD;
export const PALETTE = {
  day: {
    chassis: '#151b23', box: '#1b232d', head: '#26313e', line: '#364352', label: '#8fb4d9',
    value: '#f1f5f9', unit: '#95a3b3', glass: '#05080c', caution: '#f5d442', chart: 1, ppi: 1
  },
  night: {
    chassis: '#06080b', box: '#0b0f14', head: '#111821', line: '#161e28', label: '#3e566e',
    value: '#6f8294', unit: '#4b5a68', glass: '#020304', caution: '#a8922f', chart: 0.7, ppi: 0.42
  }
};

const pad3 = (v) => String(Math.round(((v % 360) + 360) % 360) % 360).padStart(3, '0');
const fixed = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '—');
const NM_M = 1852;
/** Time to go: m:ss under an hour, h:mm:ss over; a dash with no way on. */
const duration = (s) => {
  if (s === null || !Number.isFinite(s)) return '—';
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
/** A waypoint's name, short enough for its box. */
const shortName = (n) => (String(n).length > 9 ? `${String(n).slice(0, 8).trimEnd()}…` : String(n)).toUpperCase();

/**
 * @param {object} THREE
 * @param {boolean} lite half the textures and half the refresh rate
 * @returns {{ mesh: object, update(day: number, ship: object, time: number, feed?: () => object|null): void, setDetail(which: string|null): void, dispose(): void }}
 */
export function consoleDisplays(THREE, lite) {
  const base = lite ? 0.5 : 1;
  /** One display's canvas and texture at `scale` (of 1024 × 576). */
  function surface() {
    const canvas = document.createElement('canvas');
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const sf = { canvas, map, c: canvas.getContext('2d'), scale: 0, stale: true, material: new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }) };
    size(sf, base);
    return sf;
  }
  /** A new size for a display's texture: its GPU copy goes, and the next upload makes it anew. */
  function size(sf, scale) {
    if (sf.scale === scale) return;
    sf.scale = scale;
    sf.canvas.width = Math.round(HALF * scale);
    sf.canvas.height = Math.round(TH * scale);
    sf.c.setTransform(scale, 0, 0, scale, 0, 0);
    sf.map.dispose();
    // A resized canvas is blank: painted at the next update even when it is not the one looked at.
    sf.stale = true;
  }
  const ecdis = surface(), radar = surface();
  const { inner: a, outer: b, top: t, bottom: d } = DISPLAY;
  const face = new THREE.BufferGeometry();
  face.setAttribute('position', new THREE.Float32BufferAttribute([
    -b, t, 0, -b, d, 0, -a, t, 0, -a, d, 0,
    a, t, 0, a, d, 0, b, t, 0, b, d, 0
  ], 3));
  face.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0], 2));
  face.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  face.addGroup(0, 6, 0);
  face.addGroup(6, 6, 1);
  const mesh = new THREE.Mesh(face, [ecdis.material, radar.material]);
  mesh.name = 'console-displays';
  let previous = '', next = 0, detail = null, turn = radar;
  // The context being painted (each display's in turn).
  let c = ecdis.c;

  const rect = (x, y, w, h, colour) => { c.fillStyle = colour; c.fillRect(x, y, w, h); };
  const frame = (x, y, w, h, colour) => { c.strokeStyle = colour; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2); };
  const text = (x, y, str, size, colour, align = 'left', weight = 'bold') => {
    c.font = `${weight} ${size}px ui-monospace, Menlo, Consolas, monospace`;
    c.fillStyle = colour; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillText(str, x, y);
  };

  // A data box: a title strip, then the value right-aligned with its unit smaller and dimmer.
  const HEAD = 38;
  function box(P, x, y, w, h, title, value, unit = '', big = 48, tone = P.value) {
    rect(x, y, w, h, P.box);
    rect(x, y, w, HEAD, P.head);
    frame(x, y, w, h, P.line);
    text(x + 10, y + 28, title, 26, P.label);
    const uw = unit ? unit.length * 17 + 10 : 0;
    const base = y + HEAD + (h - HEAD) / 2 + big * 0.36;
    text(x + w - 10 - uw, base, value, big, tone, 'right');
    if (unit) text(x + w - 10, base, unit, 28, P.unit, 'right', 'normal');
  }

  function strip(P, ox, title, right) {
    rect(ox + PAD, PAD, HALF - PAD * 2, STRIP, P.head);
    frame(ox + PAD, PAD, HALF - PAD * 2, STRIP, P.line);
    text(ox + PAD + 14, PAD + 33, title, 28, P.label);
    text(ox + HALF - PAD - 14, PAD + 32, right, 24, P.unit, 'right');
  }

  /** On a display's strip after its title: her most important alert now, flashing until it is acknowledged. */
  function alertLine(P, a, x) {
    const night = P === PALETTE.night, tone = (night ? { alarm: '#a5382d', warning: '#94611f' } : { alarm: '#ff5a48', warning: '#ffa23a' })[a.level] ?? P.caution, w = HALF - PAD - 6 - x;
    if (a.lit) rect(x, PAD + 5, w, STRIP - 10, tone);
    const more = a.waiting > 1 ? `+${a.waiting - 1}` : '';
    text(x + 10, PAD + 32, clip(a.text, Math.floor((w - 24) / 14.5) - (more ? more.length + 1 : 0)), 24, a.lit ? P.glass : tone);
    if (more) text(HALF - PAD - 14, PAD + 32, more, 24, a.lit ? P.glass : tone, 'right');
  }

  // The station's picture cropped to fill the area (centred), or a blank glass. The stations draw in their
  // night palettes at night (main.js): the copy is dimmed more for the dark wheelhouse, the PPI's bright
  // echoes and vectors most.
  function picture(P, src, x, y, w, h, square, alpha) {
    rect(x, y, w, h, P.glass);
    const sw = src?.width ?? 0, sh = src?.height ?? 0;
    if (sw > 2 && sh > 2) {
      let cw = sw, ch = sh;
      if (square) cw = ch = Math.min(sw, sh);
      else if (sw / sh > w / h) cw = sh * w / h;
      else ch = sw * h / w;
      c.globalAlpha = alpha;
      // A station in its own window (js/panes.js) draws in another document: a copy that fails leaves the glass.
      try { c.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h); } catch { /* the glass stays */ }
      c.globalAlpha = 1;
    } else {
      text(x + w / 2, y + h / 2 + 10, 'NO PICTURE', 28, P.unit, 'center');
    }
    frame(x, y, w, h, P.line);
  }

  // Port display: the ECDIS, chart on the left and the own-ship data column beside it.
  function paintEcdis(P, ship, f) {
    c = ecdis.c;
    rect(0, 0, HALF, TH, P.chassis);
    rect(HALF - 3, 0, 3, TH, '#000000');
    // The strip: the leg's course to steer and the next one, as the station's route box has them.
    const r = f?.route ?? null;
    strip(P, 0, 'ECDIS', !r ? 'NO ROUTE MONITORED' : r.end ? 'ROUTE END' : `CTS ${pad3(r.cts)}°   NEXT ${r.next === null ? '—' : `${pad3(r.next)}°`}`);
    // The chart, then two columns: own ship's motion, and the route to the next waypoint.
    const colW = 186, chartW = HALF - PAD * 3 - colW * 2 - 8;
    picture(P, f?.ecdis, PAD, BODY_Y, chartW, BODY_H, false, P.chart);
    const ax = PAD * 2 + chartW, bx = ax + colW + 8, bh = (BODY_H - 3 * 8) / 4, y = (k) => BODY_Y + (bh + 8) * k;
    box(P, ax, y(0), colW, bh, 'HDG', `${pad3(f?.hdg ?? ship.heading)}°`, '', 44);
    box(P, ax, y(1), colW, bh, 'COG', `${pad3(f?.cog ?? ship.heading)}°`, '', 44);
    box(P, ax, y(2), colW, bh, 'SOG', fixed(f?.sog), 'kn', 44);
    box(P, ax, y(3), colW, bh, 'DEPTH', f?.depth == null ? '***' : fixed(f.depth), 'm', 44);
    box(P, bx, y(0), colW, bh, r ? `WPT ${r.no}/${r.of}` : 'WPT', r ? shortName(r.name) : '***', '', 34);
    box(P, bx, y(1), colW, bh, 'DIST', r ? (r.dist / NM_M < 10 ? (r.dist / NM_M).toFixed(2) : (r.dist / NM_M).toFixed(1)) : '***', 'NM', 40);
    box(P, bx, y(2), colW, bh, 'TTG', r ? duration(r.ttg) : '***', '', 40);
    const over = !!r && Math.abs(r.xtd) > r.limit;
    box(P, bx, y(3), colW, bh, 'XTD', r ? String(Math.round(Math.abs(r.xtd))) : '***', r ? `m ${r.xtd >= 0 ? 'S' : 'P'}` : '', 40, over ? P.caution : P.value);
  }
  // Starboard display: the radar, its PPI between two data columns.
  function paintRadar(P, ship, f) {
    c = radar.c;
    rect(0, 0, HALF, TH, P.chassis);
    rect(0, 0, 3, TH, '#000000');
    const side = (HALF - PAD * 4 - BODY_H) / 2;
    // She looks ahead over the radar: what the alarm monitor beside it (js/bridge-gauges.js) has most to say stands here.
    strip(P, 0, 'RADAR', f?.alert ? '' : 'X-BAND');
    if (f?.alert) alertLine(P, f.alert, 122);
    const lx = PAD, px = lx + side + PAD, rx = px + BODY_H + PAD;
    const sh3 = (BODY_H - 2 * 8) / 3;
    box(P, lx, BODY_Y, side, sh3, 'RANGE', f?.range ?? '—', 'NM', 44);
    box(P, lx, BODY_Y + sh3 + 8, side, sh3, 'RINGS', f?.rings ?? '—', 'NM', 44);
    box(P, lx, BODY_Y + (sh3 + 8) * 2, side, sh3, 'MODE', f?.mode ?? '—', '', 38);
    picture(P, f?.radar, px, BODY_Y, BODY_H, BODY_H, true, P.ppi);
    box(P, rx, BODY_Y, side, sh3, 'HDG', `${pad3(f?.hdg ?? ship.heading)}°`, '', 44);
    box(P, rx, BODY_Y + sh3 + 8, side, sh3, 'STW', fixed(f?.stw), 'kn', 44);
    box(P, rx, BODY_Y + (sh3 + 8) * 2, side, sh3, 'TRACKS', f ? String(f.tracks ?? 0) : '—', '', 44);
  }

  /**
   * Repaint each at most every 0.2 s (0.4 s in Lite), in turn, so that no frame uploads both; once a second
   * while the run is paused (`feed().paused`). `feed` is asked only when a repaint is due: it gives the
   * stations' canvases and readouts; without one the faces still show the own ship's heading. Close up
   * on one display, only that one is painted (the other once after a change of size).
   */
  function update(day, ship, time, feed) {
    if (time < next && next - time <= 1) return;
    const every = lite ? 0.4 : 0.2, f = feed?.() ?? null;
    next = time + (detail || !f ? every : f.paused ? 0.5 : every / 2);
    const night = day <= 0.45;
    if (!f) {
      const key = `${Math.round(ship.heading)}:${night}:${detail}`;
      if (key === previous) return;
      previous = key;
    } else previous = '';
    const P = night ? PALETTE.night : PALETTE.day;
    turn = detail ? (detail === 'ecdis' ? ecdis : radar) : turn === ecdis ? radar : ecdis;
    if (turn === ecdis || ecdis.stale || !f) { paintEcdis(P, ship, f); ecdis.map.needsUpdate = true; ecdis.stale = false; }
    if (turn === radar || radar.stale || !f) { paintRadar(P, ship, f); radar.map.needsUpdate = true; radar.stale = false; }
  }

  /**
   * A close-up on one display ('ecdis' or 'radar'), or none: that display's texture at DETAIL times its
   * size (Lite: the full one), repainted at once; the other back to its own.
   */
  function setDetail(which) {
    const w = which === 'ecdis' || which === 'radar' ? which : null;
    if (w === detail) return;
    detail = w;
    size(ecdis, w === 'ecdis' ? base * DETAIL : base);
    size(radar, w === 'radar' ? base * DETAIL : base);
    next = 0;
    previous = '';
  }

  return {
    mesh, update, setDetail,
    get detail() { return detail; },
    /** Texture sizes [ecdis, radar] (px wide), for the checks. */
    get sizes() { return [ecdis.canvas.width, radar.canvas.width]; },
    dispose() { mesh.geometry.dispose(); for (const sf of [ecdis, radar]) { sf.material.dispose(); sf.map.dispose(); } }
  };
}
