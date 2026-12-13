/* ── Start screen chart ────────────────────────────────────────────────
   The New session dialog's area chooser, drawn as a chart-folio index: the
   Sea of Marmara with the Istanbul and Çanakkale charts framed where they
   lie, insets along its lower-left and upper-left corners for the Straits of
   Gibraltar, Dover and Singapore (as a chart sets a distant area in an inset), and beside it a "Training waters"
   column with the fictional strait and the open sea of the Imazu cases. The frames themselves are radio
   inputs laid over the canvas (js/main.js); this module only lays out and
   draws. Data: data/areas/previews.json (scripts/build-previews.mjs). */

import { IMAZU_TABLE, imazuCaseNumber } from './colreg/imazu.js';

/** The chart's size in CSS pixels, and the share the Marmara overview takes. */
export const START_CHART = Object.freeze({ width: 680, height: 440, overview: 0.68, gap: 8, pad: 9, caption: 18, header: 20 });

/** Colours: an S-52 dusk-like palette on the dialog's dark sheet. */
export const START_COLOURS = Object.freeze({
  sea: '#0d1722', seaInset: '#0f1b28', land: '#1d2420', shore: '#3a4840',
  landBasin: '#27332c', shoreBasin: '#607a6b', passage: '#e080e0',
  graticule: '#1a2836', graticuleLand: 'rgba(200, 220, 235, 0.045)', neatline: '#2d3d4e',
  water: '#66849e', label: '#8ea2b4', labelBg: 'rgba(11, 18, 26, 0.78)',
  column: '#3d4c5c', columnBg: '#0b121a', columnRule: '#23303d',
  tssZone: 'rgba(196, 94, 196, 0.24)', tss: '#c864c8', dw: '#d474d4',
  bridge: '#a9b8c6', light: '#d87ad8',
  ring: '#2d4156', own: '#e8eef4', target: '#7ccbf8', targetFill: 'rgba(124, 203, 248, 0.22)', vector: '#7ccbf8'
});

/** Dimmed S-52 night-like palette when the bridge is on night lighting. */
export const START_NIGHT_COLOURS = Object.freeze({
  sea: '#070c12', seaInset: '#080e16', land: '#121714', shore: '#26322b',
  landBasin: '#19231d', shoreBasin: '#3e5347', passage: '#aa5eaa',
  graticule: '#111b26', graticuleLand: 'rgba(160, 185, 205, 0.035)', neatline: '#1f2b38',
  water: '#40586d', label: '#637687', labelBg: 'rgba(7, 11, 16, 0.84)',
  column: '#283440', columnBg: '#060a0f', columnRule: '#19232d',
  tssZone: 'rgba(140, 68, 140, 0.22)', tss: '#8f4a8f', dw: '#9b529b',
  bridge: '#778594', light: '#a356a3',
  ring: '#1d2b3a', own: '#bac6d1', target: '#4e91b5', targetFill: 'rgba(78, 145, 181, 0.18)', vector: '#4e91b5'
});

const COS = Math.cos(40.65 * Math.PI / 180);
const MARGIN_DEG = 0.32;
const MIN_FRAME = Object.freeze({ w: 50, h: 64 });
/**
 * The far insets' height on the overview (px), the least an inset is shrunk to where its row is short
 * (the Mediterranean's, as wide as two), their margin from its edge and the width kept clear for the scale bar.
 */
const FAR_INSET = Object.freeze({ h: 96, minH: 80, margin: 6, scaleBar: 120 });

/**
 * Where everything sits on a chart of w by h CSS pixels: the overview's projection, each
 * area's frame (x, y, w, h) and the insets of the training waters.
 */
export function startChartLayout(previews, w = START_CHART.width, h = START_CHART.height) {
  const { gap, pad, caption, header } = START_CHART;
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
    // Keep narrow straits (Istanbul) a comfortable click target, centred on the strait.
    const fwPx = Math.max(x1 - x0, MIN_FRAME.w);
    const fhPx = Math.max(y1 - y0, MIN_FRAME.h);
    const fx = Math.max(ov.x + 2, Math.min(ov.x + ov.w - fwPx - 2, (x0 + x1 - fwPx) / 2));
    const fy = Math.max(ov.y + 2, Math.min(ov.y + ov.h - fhPx - 2, (y0 + y1 - fhPx) / 2));
    frames[id] = { x: fx, y: fy, w: fwPx, h: fhPx };
  }
  // Areas far off the overview: insets along its lower-left corner, each at its own true shape, clear
  // of the scale bar; those that do not fit there go along its upper-left corner, over Thrace.
  const rows = [ov.y + ov.h - FAR_INSET.h - FAR_INSET.margin, ov.y + FAR_INSET.margin];
  let fx = ov.x + FAR_INSET.margin, row = 0;
  for (const [id, inset] of Object.entries(previews.insets ?? {})) {
    const [fw, fs, fe, fn] = inset.frame;
    const cos = Math.cos(((fs + fn) / 2) * Math.PI / 180);
    const aspect = ((fe - fw) * cos) / (fn - fs);
    let fh = FAR_INSET.h, fwPx = fh * aspect;
    if (row === 0 && fx > ov.x + FAR_INSET.margin && fx + fwPx > ov.x + ov.w - FAR_INSET.scaleBar) { row = 1; fx = ov.x + FAR_INSET.margin; }
    // The top row has no scale bar: an inset too wide for what is left of it is shrunk to fit.
    const room = ov.x + ov.w - FAR_INSET.margin - fx;
    if (row === 1 && fwPx > room) { fh = Math.max(FAR_INSET.minH, room / aspect); fwPx = fh * aspect; }
    frames[id] = { x: fx, y: rows[row], w: fwPx, h: fh, far: true };
    fx += fwPx + FAR_INSET.margin;
  }
  // The training waters: a column of two insets under its header, each under its tag line.
  const col = { x: ovW + gap, y: 0, w: w - ovW - gap, h };
  const insetH = (col.h - header - 3 * pad - 2 * caption) / 2;
  const inset = (i) => ({ x: col.x + pad, y: col.y + header + pad + caption + i * (insetH + pad + caption), w: col.w - 2 * pad, h: insetH });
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

function drawLabelChip(ctx, text, x, y, bg, fg, align = 'left', baseline = 'top') {
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  const tw = ctx.measureText(text).width;
  const px = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
  const py = baseline === 'middle' ? y - 5 : baseline === 'bottom' ? y - 10 : y - 1;
  ctx.fillStyle = bg;
  ctx.fillRect(px - 2, py, tw + 4, 11);
  ctx.fillStyle = fg;
  ctx.fillText(text, x, y);
}

function drawOverview(ctx, previews, L, C) {
  const ov = L.overview;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ov.x, ov.y, ov.w, ov.h);
  ctx.clip();
  ctx.fillStyle = C.sea;
  ctx.fillRect(ov.x, ov.y, ov.w, ov.h);
  // Graticule every half degree across the sea.
  const [w0, s0, e0, n0] = ov.bbox;
  const lons = [], lats = [];
  for (let lon = Math.ceil(w0 * 2) / 2; lon < e0; lon += 0.5) lons.push(lon);
  for (let lat = Math.ceil(s0 * 2) / 2; lat < n0; lat += 0.5) lats.push(lat);
  ctx.strokeStyle = C.graticule;
  ctx.lineWidth = 1;
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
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
  // Inside each strait's chart bounds, its own coastline: the narrows open as they are.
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
  // Faint graticule continuation over land so the chart reads as one sheet.
  ctx.strokeStyle = C.graticuleLand;
  ctx.lineWidth = 1;
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
  }
  // The seas' names, in the chart's italic for water.
  ctx.fillStyle = C.water;
  ctx.font = 'italic 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [name, lon, lat] of [['Sea of Marmara', 28.0, 40.72], ['Black Sea', 28.9, 41.64], ['Aegean Sea', 25.75, 40.1]]) {
    const [x, y] = ov.project(lon, lat);
    if (x > ov.x + 36 && x < ov.x + ov.w - 36 && y > ov.y + 22 && y < ov.y + ov.h - 14) ctx.fillText(name, x, y);
  }
  // Chart neatline, border ticks and graticule labels along the top and left edges (drawn over land).
  ctx.strokeStyle = C.neatline;
  ctx.lineWidth = 1;
  ctx.strokeRect(ov.x + 0.5, ov.y + 0.5, ov.w - 1, ov.h - 1);
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.strokeStyle = C.neatline;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, ov.y + ov.h - 4); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
    if (x > ov.x + 42 && x < ov.x + ov.w - 34) {
      drawLabelChip(ctx, `${lon.toFixed(1)}°E`, x + 3, ov.y + 5, C.labelBg, C.label, 'left', 'top');
    }
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.strokeStyle = C.neatline;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + 4, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ov.x + ov.w - 4, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
    if (y > ov.y + 22 && y < ov.y + ov.h - 14) {
      drawLabelChip(ctx, `${lat.toFixed(1)}°N`, ov.x + 3, y, C.labelBg, C.label, 'left', 'middle');
    }
  }
  // Nautical-mile scale bar in the lower-right corner (1° latitude = 60 NM).
  const nm30 = (ov.k / 60) * 30;
  const sx1 = ov.x + ov.w - 14, sx0 = sx1 - nm30, sy = ov.y + ov.h - 11;
  ctx.fillStyle = C.labelBg;
  ctx.fillRect(sx0 - 5, sy - 12, nm30 + 16, 19);
  ctx.strokeStyle = C.label;
  ctx.fillStyle = C.label;
  ctx.lineWidth = 1;
  ctx.fillRect(sx0, sy, nm30 / 2, 2.5);
  ctx.strokeRect(sx0 + 0.5, sy + 0.5, nm30 - 1, 2);
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left'; ctx.fillText('0', sx0, sy - 2);
  ctx.textAlign = 'center'; ctx.fillText('15', sx0 + nm30 / 2, sy - 2);
  ctx.textAlign = 'right'; ctx.fillText('30 NM', sx1 + 6, sy - 2);
  ctx.restore();
}

/** An inset's sea; its name is the frame's tag over it (js/main.js). */
function insetBox(ctx, r, C) {
  ctx.fillStyle = C.seaInset;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

/** A far area's inset on the overview: its coastline and traffic lanes, at its own scale, in a neatline. */
function drawFarInset(ctx, inset, r, C) {
  const [fw, fs, fe, fn] = inset.frame;
  const cos = Math.cos(((fs + fn) / 2) * Math.PI / 180), k = r.h / (fn - fs);
  const toXY = (lon, lat) => [r.x + (lon - fw) * cos * k, r.y + (fn - lat) * k];
  const basin = !!inset.passages?.length;
  ctx.save();
  // A gap of the overview's sea round it, so it reads as laid on the sheet.
  ctx.fillStyle = C.sea;
  ctx.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  insetBox(ctx, r, C);
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  ctx.fillStyle = basin ? (C.landBasin ?? C.land) : C.land;
  ctx.strokeStyle = basin ? (C.shoreBasin ?? C.shore) : C.shore;
  ctx.lineWidth = basin ? 1.0 : 0.8;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const ring of inset.land) {
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = toXY(ring[i], ring[i + 1]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
  ctx.stroke();
  // The passages' tracks (the Mediterranean's), dashed.
  if (basin) {
    // Draw shared prefix segments once so overlapping western legs keep crisp, uniform dashes.
    const segs = [];
    const lead = inset.passages[0];
    for (let idx = 0; idx < inset.passages.length; idx++) {
      const p = inset.passages[idx];
      let start = 0;
      if (idx > 0) {
        let shared = 0;
        while (shared + 1 < p.length && shared + 1 < lead.length && p[shared] === lead[shared] && p[shared + 1] === lead[shared + 1]) shared += 2;
        if (shared >= 4) start = shared - 2;
      }
      segs.push(start > 0 ? p.slice(start) : p);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Subtle sea-coloured casing keeps the dashed tracks legible past islands at 80–96 px height.
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = C.seaInset;
    ctx.lineWidth = 2.6;
    for (const s of segs) path(ctx, s, toXY, false), ctx.stroke();
    ctx.restore();
    const trackCol = C.passage ?? C.tss;
    ctx.strokeStyle = trackCol;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4.5, 3]);
    for (const s of segs) path(ctx, s, toXY, false), ctx.stroke();
    ctx.setLineDash([]);
    // Small terminal markers anchor the passages' ends (Gibraltar, Port Said, Çanakkale).
    ctx.fillStyle = trackCol;
    for (let idx = 0; idx < inset.passages.length; idx++) {
      const p = inset.passages[idx];
      if (p.length < 4) continue;
      const ends = idx === 0 ? [0, p.length - 2] : [p.length - 2];
      for (const o of ends) {
        const [x, y] = toXY(p[o], p[o + 1]);
        ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 2 * Math.PI); ctx.fill();
      }
    }
  }
  // The traffic lanes, an arrow each way at mid-length.
  for (const lane of inset.lanes) {
    const p = lane.line, mid = Math.max(0, Math.floor(p.length / 4) - 1) * 2;
    if (p.length < 4) continue;
    const [x0, y0] = toXY(p[mid], p[mid + 1]), [x1, y1] = toXY(p[mid + 2], p[mid + 3]);
    arrow(ctx, (x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0), 15, C.tss);
  }
  ctx.restore();
  ctx.strokeStyle = C.neatline; ctx.lineWidth = 1;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
}

function drawFictional(ctx, previews, r, C) {
  const f = previews.fictional;
  insetBox(ctx, r, C);
  // Frame the strait itself (the TSS extent plus a margin) so its lanes, DW routes and bridge read clearly.
  let minE = Infinity, maxE = -Infinity, minN = Infinity, maxN = -Infinity;
  for (const line of [...f.tss.boundaries, ...f.tss.lanes.map((l) => l.line)]) {
    for (let i = 0; i < line.length; i += 2) {
      if (line[i] < minE) minE = line[i];
      if (line[i] > maxE) maxE = line[i];
      if (line[i + 1] < minN) minN = line[i + 1];
      if (line[i + 1] > maxN) maxN = line[i + 1];
    }
  }
  const margin = 650;
  const spanN = Math.max(1000, (maxN - minN) + 2 * margin);
  const ce = (minE + maxE) / 2, cn = (minN + maxN) / 2;
  const k = r.h / spanN;
  const ox = r.x + r.w / 2, oy = r.y + r.h / 2;
  const toXY = (e, n) => [ox + (e - ce) * k, oy + (cn - n) * k];
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  // Subtle 2 km chart grid over the sea.
  ctx.strokeStyle = C.graticule; ctx.lineWidth = 1;
  for (let g = -6000; g <= 6000; g += 2000) {
    const [gx] = toXY(g, 0), [, gy] = toXY(0, g);
    ctx.beginPath(); ctx.moveTo(Math.round(gx) + 0.5, r.y); ctx.lineTo(Math.round(gx) + 0.5, r.y + r.h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x, Math.round(gy) + 0.5); ctx.lineTo(r.x + r.w, Math.round(gy) + 0.5); ctx.stroke();
  }
  ctx.fillStyle = C.land; ctx.strokeStyle = C.shore; ctx.lineWidth = 0.9;
  for (const ring of f.land) { path(ctx, ring, toXY, true); ctx.fill(); ctx.stroke(); }
  // The traffic separation scheme: zones tinted, boundaries dashed, two lane arrows each way.
  ctx.fillStyle = C.tssZone;
  for (const z of f.tss.zones) { path(ctx, z, toXY, true); ctx.fill(); }
  ctx.strokeStyle = C.tss; ctx.lineWidth = 0.9; ctx.setLineDash([4, 3]);
  for (const line of f.tss.boundaries) { path(ctx, line, toXY, false); ctx.stroke(); }
  // The deep-water routes' limits (INT 1 M27): finer dashes.
  ctx.strokeStyle = C.dw; ctx.lineWidth = 0.9; ctx.setLineDash([2, 2]);
  for (const d of f.tss.deepWater) for (const l of d.limits) { path(ctx, l, toXY, false); ctx.stroke(); }
  ctx.setLineDash([]);
  for (const lane of f.tss.lanes) {
    const p = lane.line, pts = p.length / 2;
    for (const frac of [0.28, 0.74]) {
      const idx = Math.max(0, Math.min(pts - 2, Math.floor(pts * frac))) * 2;
      const [x0, y0] = toXY(p[idx], p[idx + 1]), [x1, y1] = toXY(p[idx + 2], p[idx + 3]);
      arrow(ctx, (x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0), 13, C.tss);
    }
  }
  // Suspension bridge across the narrows (INT 1 D22 twin bar + abutments).
  for (const b of f.bridges ?? []) {
    const [x0, y0] = toXY(b.line[0], b.line[1]), [x1, y1] = toXY(b.line[2], b.line[3]);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * 1.6, ny = dx / len * 1.6;
    ctx.strokeStyle = C.bridge; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x0 + nx, y0 + ny); ctx.lineTo(x1 + nx, y1 + ny);
    ctx.moveTo(x0 - nx, y0 - ny); ctx.lineTo(x1 - nx, y1 - ny);
    ctx.moveTo(x0 + nx * 1.8, y0 + ny * 1.8); ctx.lineTo(x0 - nx * 1.8, y0 - ny * 1.8);
    ctx.moveTo(x1 + nx * 1.8, y1 + ny * 1.8); ctx.lineTo(x1 - nx * 1.8, y1 - ny * 1.8);
    ctx.stroke();
    if (b.clearance) {
      ctx.fillStyle = C.label; ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(`${b.clearance}m`, x1 + 4, (y0 + y1) / 2);
    }
  }
  // Four entrance lighthouses (magenta flare symbol).
  for (const [le, ln] of f.lights ?? []) {
    const [lx, ly] = toXY(le, ln);
    const dir = le < ce ? -1 : 1;
    ctx.fillStyle = C.light;
    ctx.beginPath(); ctx.arc(lx, ly, 1.5, 0, 2 * Math.PI); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(lx + dir * 1.5, ly - 1);
    ctx.lineTo(lx + dir * 7, ly - 4.5);
    ctx.lineTo(lx + dir * 5.5, ly - 1);
    ctx.closePath(); ctx.fill();
  }
  // DW label placed cleanly on the west shore with a short leader pointing to the west DW limit.
  if (f.tss.deepWater.length) {
    let bestE = Infinity, bestN = -2200;
    for (const d of f.tss.deepWater) {
      for (const l of d.limits) {
        for (let i = 0; i < l.length; i += 2) {
          if (Math.abs(l[i + 1] - (-2200)) <= 400 && l[i] < bestE) { bestE = l[i]; bestN = l[i + 1]; }
        }
      }
    }
    if (Number.isFinite(bestE)) {
      const [x, y] = toXY(bestE, bestN);
      const tx = Math.min(x - 16, ox - 28);
      ctx.strokeStyle = C.dw; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(tx + 2, y); ctx.lineTo(x - 2, y); ctx.stroke();
      ctx.fillStyle = C.dw; ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText('DW', tx, y);
    }
  }
  ctx.restore();
}

function arrow(ctx, x, y, a, len, colour) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.25;
  ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2 - 4, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(len / 2, 0); ctx.lineTo(len / 2 - 5, -3); ctx.lineTo(len / 2 - 5, 3); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawImazu(ctx, r, caseNumber, C) {
  insetBox(ctx, r, C);
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2 + 4, R = Math.min(r.w, r.h) * 0.395, k = R / 6;
  // Meeting-point reticle and range rings at 2, 4 and 6 NM, with compass rose ticks.
  ctx.strokeStyle = C.ring; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy);
  ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  for (const nm of [2, 4, 6]) { ctx.beginPath(); ctx.arc(cx, cy, nm * k, 0, 2 * Math.PI); ctx.stroke(); }
  for (let d = 0; d < 360; d += 10) {
    const a = d * Math.PI / 180, r0 = 6 * k;
    const r1 = r0 + (d % 90 === 0 ? 6.5 : d % 30 === 0 ? 5 : 3);
    ctx.beginPath(); ctx.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); ctx.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); ctx.stroke();
  }
  ctx.fillStyle = C.label; ctx.font = '700 8.5px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - 6 * k - 11);
  // Range-ring labels along the 315° (NW) radial, which is clear in all 22 Imazu cases.
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  const nw = 315 * Math.PI / 180;
  for (const [nm, text] of [[2, '2'], [4, '4'], [6, '6 NM']]) {
    const lx = cx + Math.sin(nw) * nm * k, ly = cy - Math.cos(nw) * nm * k;
    drawLabelChip(ctx, text, lx - (nm === 6 ? 2 : 0), ly - (nm === 6 ? 2 : 0), C.seaInset, C.label, 'center', 'middle');
  }
  // Own ship 6 NM south heading north; each target where the table puts her, with her vector.
  const ship = (x, y, hdg, colour, fill) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(hdg * Math.PI / 180);
    ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.lineTo(3.8, 4.5); ctx.lineTo(-3.8, 4.5); ctx.closePath();
    ctx.strokeStyle = C.seaInset; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = C.seaInset; ctx.fill();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = colour; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
  };
  const vector = (x, y, hdg, len, colour) => {
    const a = hdg * Math.PI / 180;
    const x1 = x + Math.sin(a) * len, y1 = y - Math.cos(a) * len;
    ctx.strokeStyle = colour; ctx.lineWidth = 1.25; ctx.setLineDash([4, 2.5]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x1, y1, 1.5, 0, 2 * Math.PI); ctx.fill();
  };
  vector(cx, cy + 6 * k, 0, 3 * k, C.own);
  ship(cx, cy + 6 * k, 0, C.own, C.own);
  for (const [X, Y, psi] of IMAZU_TABLE[imazuCaseNumber(caseNumber) - 1]) {
    const x = cx + Y * k, y = cy - X * k, range = Math.hypot(X, Y);
    vector(x, y, psi, range / 2 * k, C.vector);
    ship(x, y, psi, C.target, C.targetFill);
  }
  ctx.fillStyle = C.label; ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(`Case ${caseNumber}`, r.x + r.w - 6, r.y + r.h - 5);
  ctx.restore();
}

/**
 * Draws the whole chart on a canvas sized w by h CSS pixels (backing store in device pixels).
 * @param {HTMLCanvasElement} canvas
 * @param {object} previews data/areas/previews.json
 * @param {{ imazuCase?: number, night?: boolean }} o
 */
export function drawStartChart(canvas, previews, { imazuCase = 1, night = false } = {}) {
  const w = START_CHART.width, h = START_CHART.height;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const C = night ? START_NIGHT_COLOURS : START_COLOURS;
  const L = startChartLayout(previews, w, h);
  drawOverview(ctx, previews, L, C);
  for (const [id, inset] of Object.entries(previews.insets ?? {})) if (L.frames[id]) drawFarInset(ctx, inset, L.frames[id], C);
  const col = L.column;
  ctx.save();
  ctx.fillStyle = C.columnBg;
  ctx.fillRect(col.x, col.y, col.w, col.h);
  ctx.strokeStyle = C.column; ctx.lineWidth = 1;
  ctx.strokeRect(col.x + 0.5, col.y + 0.5, col.w - 1, col.h - 1);
  ctx.strokeRect(col.x + 3.5, col.y + 3.5, col.w - 7, col.h - 7);
  ctx.strokeStyle = C.columnRule;
  ctx.beginPath();
  ctx.moveTo(col.x + 4, col.y + START_CHART.header + 0.5);
  ctx.lineTo(col.x + col.w - 4, col.y + START_CHART.header + 0.5);
  ctx.stroke();
  ctx.fillStyle = C.label;
  ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TRAINING WATERS', col.x + col.w / 2, col.y + (START_CHART.header + 4) / 2);
  ctx.restore();
  drawFictional(ctx, previews, L.frames.fictional, C);
  drawImazu(ctx, L.frames.imazu, imazuCase, C);
  return L;
}
