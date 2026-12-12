/* ── Start screen chart ────────────────────────────────────────────────
   The New session dialog's area chooser, drawn as a chart-folio index: the
   Sea of Marmara with the Istanbul and Çanakkale charts framed where they
   lie, and beside it a "Training waters" column with the fictional strait
   and the open sea of the Imazu cases. The frames themselves are radio
   inputs laid over the canvas (js/main.js); this module only lays out and
   draws. Data: data/areas/previews.json (scripts/build-previews.mjs). */

import { IMAZU_TABLE, imazuCaseNumber } from './colreg/imazu.js';

/** The chart's size in CSS pixels, and the share the Marmara overview takes. */
export const START_CHART = Object.freeze({ width: 680, height: 440, overview: 0.68, gap: 8, pad: 8, caption: 18 });

/** Colours: an S-52 dusk-like palette on the dialog's dark sheet. */
export const START_COLOURS = Object.freeze({
  sea: '#0d1722', seaInset: '#0f1b28', land: '#1d2420', shore: '#3a4840', graticule: '#1a2836',
  water: '#5f7a91', label: '#8ea2b4', column: '#3d4c5c', columnBg: '#0b121a',
  tssZone: 'rgba(196, 94, 196, 0.22)', tss: '#c45ec4', dw: '#c45ec4',
  ring: '#2b3d50', own: '#e8eef4', target: '#7ccbf8', vector: '#7ccbf8'
});

const COS = Math.cos(40.65 * Math.PI / 180);
const MARGIN_DEG = 0.3;

/**
 * Where everything sits on a chart of w by h CSS pixels: the overview's projection, each
 * area's frame (x, y, w, h) and the insets of the training waters.
 */
export function startChartLayout(previews, w = START_CHART.width, h = START_CHART.height) {
  const { gap, pad, caption } = START_CHART;
  const ovW = Math.round(w * START_CHART.overview);
  const ov = { x: 0, y: 0, w: ovW, h };
  // The overview: both straits with a margin, widened to fill its box at its true aspect.
  const fr = Object.values(previews.frames);
  let w0 = Math.min(...fr.map((f) => f[0])) - MARGIN_DEG, e0 = Math.max(...fr.map((f) => f[2])) + MARGIN_DEG;
  let s0 = Math.min(...fr.map((f) => f[1])) - MARGIN_DEG, n0 = Math.max(...fr.map((f) => f[3])) + MARGIN_DEG;
  const k = Math.min(ov.w / ((e0 - w0) * COS), ov.h / (n0 - s0));
  const cx = (w0 + e0) / 2, cy = (s0 + n0) / 2;
  const halfLon = ov.w / k / COS / 2, halfLat = ov.h / k / 2;
  [w0, e0, s0, n0] = [cx - halfLon, cx + halfLon, cy - halfLat, cy + halfLat];
  const project = (lon, lat) => [ov.x + (lon - w0) * COS * k, ov.y + (n0 - lat) * k];
  const frames = {};
  for (const [id, [fw, fs, fe, fn]] of Object.entries(previews.frames)) {
    const [x0, y0] = project(fw, fn), [x1, y1] = project(fe, fs);
    frames[id] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  // The training waters: a column of two insets, each under its caption line.
  const col = { x: ovW + gap, y: 0, w: w - ovW - gap, h };
  const insetH = (col.h - 3 * pad - 2 * caption) / 2;
  const inset = (i) => ({ x: col.x + pad, y: col.y + pad + caption + i * (insetH + pad + caption), w: col.w - 2 * pad, h: insetH });
  frames.fictional = inset(0);
  frames.imazu = inset(1);
  return { width: w, height: h, overview: { ...ov, bbox: [w0, s0, e0, n0], k, project }, column: col, frames };
}

/* ── Drawing ── */

const path = (ctx, flat, toXY, close) => {
  ctx.beginPath();
  for (let i = 0; i < flat.length; i += 2) {
    const [x, y] = toXY(flat[i], flat[i + 1]);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
};

function drawOverview(ctx, previews, L) {
  const C = START_COLOURS, ov = L.overview;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ov.x, ov.y, ov.w, ov.h);
  ctx.clip();
  ctx.fillStyle = C.sea;
  ctx.fillRect(ov.x, ov.y, ov.w, ov.h);
  // Graticule every half degree, labelled along the top and left edges.
  const [w0, s0, e0, n0] = ov.bbox;
  ctx.strokeStyle = C.graticule;
  ctx.lineWidth = 1;
  ctx.fillStyle = C.label;
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let lon = Math.ceil(w0 * 2) / 2; lon < e0; lon += 0.5) {
    const [x] = ov.project(lon, n0);
    ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, ov.y); ctx.lineTo(Math.round(x) + 0.5, ov.y + ov.h); ctx.stroke();
    ctx.fillText(`${lon.toFixed(1)}°E`, x + 3, ov.y + ov.h - 4);
  }
  for (let lat = Math.ceil(s0 * 2) / 2; lat < n0; lat += 0.5) {
    const [, y] = ov.project(w0, lat);
    ctx.beginPath(); ctx.moveTo(ov.x, Math.round(y) + 0.5); ctx.lineTo(ov.x + ov.w, Math.round(y) + 0.5); ctx.stroke();
    ctx.fillText(`${lat.toFixed(1)}°N`, ov.x + 3, y - 3);
  }
  // Land.
  ctx.fillStyle = C.land;
  ctx.strokeStyle = C.shore;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (const ring of previews.overview.land) {
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = ov.project(ring[i], ring[i + 1]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
  ctx.stroke();
  // Inside each strait's frame, its own chart's coastline: the narrows open as they are.
  for (const [id, rings] of Object.entries(previews.straits ?? {})) {
    const [fw, fs, fe, fn] = previews.frames[id];
    const [x0, y0] = ov.project(fw, fn), [x1, y1] = ov.project(fe, fs);
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.fillStyle = C.sea; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = C.land;
    ctx.beginPath();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = ov.project(ring[i], ring[i + 1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.stroke();
    ctx.restore();
  }
  // The seas' names, in the chart's italic for water.
  ctx.fillStyle = C.water;
  ctx.font = 'italic 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const [name, lon, lat] of [['Sea of Marmara', 28.0, 40.72], ['Black Sea', 29.0, 41.62], ['Aegean Sea', 25.75, 40.1]]) {
    const [x, y] = ov.project(lon, lat);
    if (x > ov.x + 30 && x < ov.x + ov.w - 30 && y > ov.y + 12 && y < ov.y + ov.h - 12) ctx.fillText(name, x, y);
  }
  ctx.restore();
}

/** An inset's sea; its name is the frame's tag over it (js/main.js). */
function insetBox(ctx, r) {
  const C = START_COLOURS;
  ctx.fillStyle = C.seaInset;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

function drawFictional(ctx, previews, r) {
  const C = START_COLOURS, f = previews.fictional, b = f.bounds;
  insetBox(ctx, r);
  // Fit the strait's bounds, north up, centred.
  const k = Math.min(r.w / (b.e1 - b.e0), r.h / (b.n1 - b.n0));
  const ox = r.x + (r.w - (b.e1 - b.e0) * k) / 2, oy = r.y + (r.h - (b.n1 - b.n0) * k) / 2;
  const toXY = (e, n) => [ox + (e - b.e0) * k, oy + (b.n1 - n) * k];
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  ctx.fillStyle = C.land; ctx.strokeStyle = C.shore; ctx.lineWidth = 0.8;
  for (const ring of f.land) { path(ctx, ring, toXY, true); ctx.fill(); ctx.stroke(); }
  // The traffic separation scheme: zones tinted, boundaries dashed, a lane arrow each way.
  ctx.fillStyle = C.tssZone;
  for (const z of f.tss.zones) { path(ctx, z, toXY, true); ctx.fill(); }
  ctx.strokeStyle = C.tss; ctx.lineWidth = 0.8; ctx.setLineDash([4, 3]);
  for (const line of f.tss.boundaries) { path(ctx, line, toXY, false); ctx.stroke(); }
  // The deep-water routes' limits (INT 1 M27): finer dashes.
  ctx.strokeStyle = C.dw; ctx.setLineDash([2, 2]);
  for (const d of f.tss.deepWater) for (const l of d.limits) { path(ctx, l, toXY, false); ctx.stroke(); }
  ctx.setLineDash([]);
  for (const lane of f.tss.lanes) {
    const p = lane.line, m = Math.floor(p.length / 4) * 2;
    const [x0, y0] = toXY(p[m], p[m + 1]), [x1, y1] = toXY(p[m + 2] ?? p[m], p[m + 3] ?? p[m + 1]);
    arrow(ctx, x0, y0, Math.atan2(y1 - y0, x1 - x0), 14, C.tss);
  }
  if (f.tss.deepWater.length) {
    const d = f.tss.deepWater[0].limits[0], m = Math.floor(d.length / 4) * 2;
    const [x, y] = toXY(d[m], d[m + 1]);
    ctx.fillStyle = C.dw; ctx.font = '700 9px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('DW', x - 4, y + 3);
  }
  ctx.restore();
}

function arrow(ctx, x, y, a, len, colour) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2 - 4, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(len / 2, 0); ctx.lineTo(len / 2 - 5, -3); ctx.lineTo(len / 2 - 5, 3); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawImazu(ctx, r, caseNumber) {
  const C = START_COLOURS;
  insetBox(ctx, r);
  ctx.fillStyle = C.label; ctx.font = '9px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`Case ${caseNumber}`, r.x + r.w - 5, r.y + r.h - 6);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, R = Math.min(r.w, r.h) * 0.44, k = R / 6.5;
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  // Range rings at 2, 4 and 6 NM round the meeting point, with a compass rose's ticks.
  ctx.strokeStyle = C.ring; ctx.lineWidth = 1;
  for (const nm of [2, 4, 6]) { ctx.beginPath(); ctx.arc(cx, cy, nm * k, 0, 2 * Math.PI); ctx.stroke(); }
  for (let d = 0; d < 360; d += 10) {
    const a = d * Math.PI / 180, r0 = 6 * k, r1 = r0 + (d % 30 ? 3 : 6);
    ctx.beginPath(); ctx.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); ctx.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); ctx.stroke();
  }
  ctx.fillStyle = C.label; ctx.font = '9px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - 6 * k - 9);
  // Own ship 6 NM south heading north; each target where the table puts her, with her vector.
  const ship = (x, y, hdg, colour, filled) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(hdg * Math.PI / 180);
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.5, 4); ctx.lineTo(-3.5, 4); ctx.closePath();
    ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.2;
    if (filled) ctx.fill(); else ctx.stroke();
    ctx.restore();
  };
  const vector = (x, y, hdg, len, colour) => {
    const a = hdg * Math.PI / 180;
    ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.setLineDash([3, 2]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(a) * len, y - Math.cos(a) * len); ctx.stroke();
    ctx.setLineDash([]);
  };
  vector(cx, cy + 6 * k, 0, 3 * k, C.own);
  ship(cx, cy + 6 * k, 0, C.own, true);
  for (const [X, Y, psi] of IMAZU_TABLE[imazuCaseNumber(caseNumber) - 1]) {
    const x = cx + Y * k, y = cy - X * k, range = Math.hypot(X, Y);
    vector(x, y, psi, range / 2 * k, C.vector);
    ship(x, y, psi, C.target, false);
  }
  ctx.restore();
}

/**
 * Draws the whole chart on a canvas sized w by h CSS pixels (backing store in device pixels).
 * @param {HTMLCanvasElement} canvas
 * @param {object} previews data/areas/previews.json
 * @param {{ imazuCase?: number }} o
 */
export function drawStartChart(canvas, previews, { imazuCase = 1 } = {}) {
  const w = START_CHART.width, h = START_CHART.height;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const L = startChartLayout(previews, w, h);
  drawOverview(ctx, previews, L);
  const C = START_COLOURS, col = L.column;
  ctx.fillStyle = C.columnBg;
  ctx.fillRect(col.x, col.y, col.w, col.h);
  ctx.strokeStyle = C.column; ctx.lineWidth = 1;
  ctx.strokeRect(col.x + 0.5, col.y + 0.5, col.w - 1, col.h - 1);
  ctx.strokeRect(col.x + 3.5, col.y + 3.5, col.w - 7, col.h - 7);
  drawFictional(ctx, previews, L.frames.fictional);
  drawImazu(ctx, L.frames.imazu, imazuCase);
  return L;
}
